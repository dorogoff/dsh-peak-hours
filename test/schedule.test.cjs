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
		useRef: () => ({ current: null }),
		useEffect: () => {},
		useLayoutEffect: () => {},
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

check("weekday peak is 01:00–04:00 and 06:00–10:00 UTC", () => {
	const { isOffPeak, isPeak } = plugin
	// 2026-12-03 is Thursday and not a holiday
	assert.equal(isPeak(utc(2026, 11, 3, 0, 59)), false)
	assert.equal(isOffPeak(utc(2026, 11, 3, 1, 0)), false)
	assert.equal(isPeak(utc(2026, 11, 3, 3, 59)), true)
	assert.equal(isPeak(utc(2026, 11, 3, 4, 0)), false)
	assert.equal(isPeak(utc(2026, 11, 3, 5, 59)), false)
	assert.equal(isPeak(utc(2026, 11, 3, 6, 0)), true)
	assert.equal(isPeak(utc(2026, 11, 3, 9, 59)), true)
	assert.equal(isOffPeak(utc(2026, 11, 3, 10, 0)), true)
	assert.equal(isOffPeak(utc(2026, 11, 3, 16, 30)), true)
	assert.equal(isOffPeak(utc(2026, 11, 3, 23, 59)), true)
})

check("weekends and chinese public holidays are off-peak all day", () => {
	const { isPeak, isChinesePublicHoliday } = plugin
	// saturday
	assert.equal(isPeak(utc(2026, 11, 5, 1, 0)), false)
	assert.equal(isPeak(utc(2026, 11, 5, 8, 0)), false)
	// 2026-01-04 is a sunday makeup workday in china; weekends stay off-peak
	assert.equal(isChinesePublicHoliday(utc(2026, 0, 4, 2, 0)), false)
	assert.equal(isPeak(utc(2026, 0, 4, 2, 0)), false)
	// weekday holidays: 2026-01-02 friday, 2026-02-16 monday, 2027-06-09 wednesday
	for (const at of [utc(2026, 0, 2, 1, 0), utc(2026, 1, 16, 7, 0), utc(2027, 5, 9, 6, 0)]) {
		assert.equal(isChinesePublicHoliday(at), true)
		assert.equal(isPeak(at), false)
	}
	// first weekday after spring festival 2026 (tuesday 2026-02-24) is peak again
	assert.equal(isPeak(utc(2026, 1, 24, 1, 0)), true)
})

check("one ordinary weekday spends exactly 7h at peak and switches four times", () => {
	const { isPeak } = plugin
	let peakMinutes = 0
	let switches = 0
	let previous = isPeak(utc(2026, 11, 3, 0, 0))
	for (let minute = 0; minute < 24 * 60; minute += 1) {
		const current = isPeak(utc(2026, 11, 3, Math.floor(minute / 60), minute % 60))
		if (current) peakMinutes += 1
		if (current !== previous) switches += 1
		previous = current
	}
	assert.equal(peakMinutes, 7 * 60)
	assert.equal(switches, 4)
})

check("next transition walks the two windows and the weekend", () => {
	const { nextTransition } = plugin
	const beforeFirst = nextTransition(utc(2026, 11, 3, 0, 30))
	assert.equal(beforeFirst.offPeak, false)
	assert.equal(beforeFirst.at.toISOString(), utc(2026, 11, 3, 1, 0).toISOString())
	assert.equal(minutes(utc(2026, 11, 3, 0, 30), beforeFirst.at), 30)

	const firstEnd = nextTransition(utc(2026, 11, 3, 1, 0))
	assert.equal(firstEnd.offPeak, true)
	assert.equal(firstEnd.at.toISOString(), utc(2026, 11, 3, 4, 0).toISOString())

	const gap = nextTransition(utc(2026, 11, 3, 4, 0))
	assert.equal(gap.offPeak, false)
	assert.equal(gap.at.toISOString(), utc(2026, 11, 3, 6, 0).toISOString())

	const secondEnd = nextTransition(utc(2026, 11, 3, 9, 0))
	assert.equal(secondEnd.offPeak, true)
	assert.equal(secondEnd.at.toISOString(), utc(2026, 11, 3, 10, 0).toISOString())

	// friday 2026-12-04 10:00 utc → monday 2026-12-07 01:00 utc
	const weekend = nextTransition(utc(2026, 11, 4, 10, 0))
	assert.equal(weekend.offPeak, false)
	assert.equal(weekend.at.toISOString(), utc(2026, 11, 7, 1, 0).toISOString())
	assert.equal(minutes(utc(2026, 11, 4, 10, 0), weekend.at), 63 * 60)
})

check("next transition skips a chinese public holiday in full", () => {
	const { nextTransition } = plugin
	// friday 2026-02-13 10:00 utc, then spring festival through monday 2026-02-23
	const next = nextTransition(utc(2026, 1, 13, 10, 0))
	assert.equal(next.offPeak, false)
	assert.equal(next.at.toISOString(), utc(2026, 1, 24, 1, 0).toISOString())
	// wednesday 2026-09-30 10:00 utc, national day through wednesday 2026-10-07
	const national = nextTransition(utc(2026, 8, 30, 10, 0))
	assert.equal(national.at.toISOString(), utc(2026, 9, 8, 1, 0).toISOString())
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

check("the countdown stays inside the active window", () => {
	const { isOffPeak, nextTransition, PEAK_WINDOWS_UTC, OFF_PEAK_DISCOUNT } = plugin
	assert.deepEqual(JSON.parse(JSON.stringify(PEAK_WINDOWS_UTC)), [[60, 240], [360, 600]])
	assert.equal(OFF_PEAK_DISCOUNT, "50%")
	// ordinary thursday, plus the friday evening that waits out the weekend
	const samples = []
	for (let minute = 0; minute < 24 * 60; minute += 5) {
		samples.push(utc(2026, 11, 3, Math.floor(minute / 60), minute % 60))
	}
	samples.push(utc(2026, 11, 4, 12, 0))
	samples.push(utc(2026, 1, 13, 10, 0))
	for (const now of samples) {
		const next = nextTransition(now)
		const span = minutes(now, next.at)
		const ceiling = isOffPeak(now) ? 12 * 24 * 60 : 4 * 60
		assert.ok(span > 0 && span <= ceiling, `span ${span} out of bounds at ${now.toISOString()}`)
		assert.equal(next.offPeak, !isOffPeak(now), `transition direction at ${now.toISOString()}`)
		assert.equal(isOffPeak(next.at), next.offPeak, `boundary state at ${next.at.toISOString()}`)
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
