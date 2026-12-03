/**
 * Offline checks for the peak-hours schedule math.
 *
 * The bundle is a browser artifact (`window.__ModuleLoader__`), so the test runs
 * it inside a vm with the loader stubbed, then calls the factory with minimal
 * react/primitives stubs and asserts against the exported `__internals`.
 *
 * Run: node test/schedule.test.cjs
 */
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")

const BUNDLE = path.join(__dirname, "..", "lib", "client.js")
const PACKAGE = path.join(__dirname, "..", "package.json")
const PACKAGE_NAME = "@local/dsh-peak-hours"

/** Evaluate the browser bundle and return the plugin's exported surface. */
function loadPlugin() {
	const source = fs.readFileSync(BUNDLE, "utf8")
	let definition
	const sandbox = {
		window: { __ModuleLoader__: { load: (value) => { definition = value } } },
		console,
	}
	vm.createContext(sandbox)
	vm.runInContext(source, sandbox, { filename: BUNDLE })
	assert.ok(definition !== undefined, "bundle must register itself with the module loader")
	assert.equal(definition.id, PACKAGE_NAME)

	const reactStub = {
		createElement: () => null,
		useState: () => [new Date(0), () => {}],
		useEffect: () => {},
	}
	const primitivesStub = { Tag: () => null, Tooltip: () => null, IconClockOutlineRegular: () => null }
	const exported = definition.factory((id) => {
		if (id === "react") return reactStub
		if (id === "@deepseek-ai/dsh-client-ui-primitives") return primitivesStub
		throw new Error(`unexpected module request: ${id}`)
	})
	assert.equal(typeof exported.apply, "function")
	assert.deepEqual([...exported.inject], ["slots", "locale"])
	assert.ok(exported.__internals !== undefined, "bundle must expose schedule internals")
	return exported
}

/** UTC instant helper. */
function utc(year, month, day, hour, minute) {
	return new Date(Date.UTC(year, month, day, hour, minute))
}

/** Whole minutes between two instants. */
function minutes(a, b) {
	return (b.getTime() - a.getTime()) / 60_000
}

const exported = loadPlugin()
const plugin = exported.__internals
let checks = 0
function check(name, body) {
	body()
	checks += 1
	console.log(`ok ${checks} - ${name}`)
}

check("package manifest declares a browser-only client entry", () => {
	const manifest = JSON.parse(fs.readFileSync(PACKAGE, "utf8"))
	assert.equal(manifest.name, PACKAGE_NAME)
	assert.equal(manifest.dsh.client.platform, "web")
	assert.ok(manifest.dsh.client.inject.includes("@deepseek-ai/dsh-client-locale"))
	assert.equal(manifest.exports["./client"].default, "./lib/client.js")
	assert.ok(fs.existsSync(BUNDLE))
})

check("off-peak covers 16:30–00:30 UTC", () => {
	const { isOffPeak } = plugin
	assert.equal(isOffPeak(utc(2026, 11, 3, 0, 0)), true)
	assert.equal(isOffPeak(utc(2026, 11, 3, 0, 29)), true)
	assert.equal(isOffPeak(utc(2026, 11, 3, 0, 30)), false)
	assert.equal(isOffPeak(utc(2026, 11, 3, 10, 0)), false)
	assert.equal(isOffPeak(utc(2026, 11, 3, 16, 29)), false)
	assert.equal(isOffPeak(utc(2026, 11, 3, 16, 30)), true)
	assert.equal(isOffPeak(utc(2026, 11, 3, 23, 59)), true)
})

check("one UTC day spends exactly 8h off-peak and switches twice", () => {
	const { isOffPeak } = plugin
	let offPeakMinutes = 0
	let switches = 0
	let previous = isOffPeak(utc(2026, 11, 3, 0, 0))
	for (let minute = 0; minute < 24 * 60; minute += 1) {
		const current = isOffPeak(utc(2026, 11, 3, Math.floor(minute / 60), minute % 60))
		if (current) offPeakMinutes += 1
		if (current !== previous) switches += 1
		previous = current
	}
	assert.equal(offPeakMinutes, 8 * 60)
	assert.equal(switches, 2)
})

check("next transition from off-peak before midnight", () => {
	const { nextTransition } = plugin
	const now = utc(2026, 11, 3, 23, 0)
	const next = nextTransition(now)
	assert.equal(next.offPeak, false, "switches back to peak")
	assert.equal(next.at.toISOString(), utc(2026, 11, 4, 0, 30).toISOString())
	assert.equal(minutes(now, next.at), 90)
})

check("next transition from off-peak after midnight", () => {
	const { nextTransition } = plugin
	const now = utc(2026, 11, 3, 0, 10)
	const next = nextTransition(now)
	assert.equal(next.offPeak, false)
	assert.equal(next.at.toISOString(), utc(2026, 11, 3, 0, 30).toISOString())
	assert.equal(minutes(now, next.at), 20)
})

check("next transition from peak", () => {
	const { nextTransition } = plugin
	const now = utc(2026, 11, 3, 10, 0)
	const next = nextTransition(now)
	assert.equal(next.offPeak, true)
	assert.equal(next.at.toISOString(), utc(2026, 11, 3, 16, 30).toISOString())
	assert.equal(minutes(now, next.at), 390)
})

check("next transition from the first peak minute", () => {
	const { nextTransition } = plugin
	const now = utc(2026, 11, 3, 0, 30)
	const next = nextTransition(now)
	assert.equal(next.offPeak, true)
	assert.equal(next.at.toISOString(), utc(2026, 11, 3, 16, 30).toISOString())
})

check("next transition from the first off-peak minute", () => {
	const { nextTransition } = plugin
	const now = utc(2026, 11, 3, 16, 30)
	const next = nextTransition(now)
	assert.equal(next.offPeak, false)
	assert.equal(next.at.toISOString(), utc(2026, 11, 4, 0, 30).toISOString())
})

check("countdown formatting", () => {
	const { formatSpan } = plugin
	assert.equal(formatSpan(0), "0s")
	assert.equal(formatSpan(-5_000), "0s")
	assert.equal(formatSpan(45_000), "45s")
	assert.equal(formatSpan(90_000), "1m")
	assert.equal(formatSpan(3 * 3_600_000 + 12 * 60_000 + 30_000), "3h 12m")
	assert.equal(formatSpan(7.5 * 3_600_000), "7h 30m")
})

check("the countdown never exceeds the active window", () => {
	const { isOffPeak, nextTransition, OFF_PEAK_START_UTC_MINUTES, OFF_PEAK_END_UTC_MINUTES } = plugin
	assert.equal(OFF_PEAK_START_UTC_MINUTES, 990)
	assert.equal(OFF_PEAK_END_UTC_MINUTES, 30)
	for (let minute = 0; minute < 24 * 60; minute += 5) {
		const now = utc(2026, 11, 3, Math.floor(minute / 60), minute % 60)
		const next = nextTransition(now)
		const span = minutes(now, next.at)
		const ceiling = isOffPeak(now) ? 8 * 60 : 16 * 60
		assert.ok(span > 0 && span <= ceiling, `span ${span} out of bounds at minute ${minute}`)
		assert.equal(next.offPeak, !isOffPeak(now), `transition direction at minute ${minute}`)
	}
})

check("both locales carry the same keys", () => {
	const enKeys = Object.keys(plugin.en).sort()
	const zhKeys = Object.keys(plugin.zh).sort()
	assert.deepEqual(zhKeys, enKeys)
	for (const key of enKeys) {
		assert.ok(String(plugin.en[key]).length > 0, `empty en string for ${key}`)
		assert.ok(String(plugin.zh[key]).length > 0, `empty zh string for ${key}`)
	}
})

check("apply registers the dictionaries and one composer entry", () => {
	const effects = []
	const locales = []
	const slotInjections = []
	const registrations = []
	const ctx = {
		effect: (callback, label) => {
			effects.push(label)
			const dispose = callback()
			return typeof dispose === "function" ? dispose : () => {}
		},
		locale: {
			register: (namespace, dictionaries) => {
				locales.push({ namespace, dictionaries })
				return () => {}
			},
		},
		slots: {
			inject: (name, callback) => {
				slotInjections.push(name)
				const dispose = callback()
				return typeof dispose === "function" ? dispose : () => {}
			},
			register: (options, component) => {
				registrations.push({ options, component })
				return () => {}
			},
		},
	}

	assert.equal(exported.apply(ctx), undefined)
	assert.deepEqual(effects, ["peak-hours: dictionaries"])
	assert.equal(locales.length, 1)
	assert.equal(locales[0].namespace, "peak-hours")
	assert.equal(locales[0].dictionaries.en, plugin.en)
	assert.deepEqual(slotInjections, ["conversation.input.right"])
	assert.equal(registrations.length, 1)
	assert.equal(registrations[0].options.name, "conversation.input.right")
	assert.equal(registrations[0].options.id, "peak-hours")
	assert.equal(registrations[0].options.locale, "peak-hours")
	assert.equal(typeof registrations[0].component, "function")
})

console.log(`\n${checks} checks passed`)
