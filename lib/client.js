/**
 * Peak-hours badge, browser half.
 *
 * Registers one list entry into the composer toolbar (`conversation.input.right`)
 * that shows whether DeepSeek peak or off-peak pricing currently applies, plus a
 * countdown to the next switch. Hovering (or focusing) the chip shows the full
 * window in the user's local time.
 *
 * The schedule below follows DeepSeek's published off-peak policy:
 * off-peak runs 16:30–00:30 UTC every day, peak runs 00:30–16:30 UTC.
 * Change the constants here if the policy (or the deployment) differs; the
 * package ships no build step, so this file IS the delivered bundle.
 */
window.__ModuleLoader__.load({
	id: "@local/dsh-peak-hours",
	factory: (require) => {
		const React = require("react")
		const primitives = require("@deepseek-ai/dsh-client-ui-primitives")
		const { Tag, Tooltip } = primitives
		const ClockIcon = primitives.IconClockOutlineRegular ?? null

		/** Locale namespace owned by this plugin. */
		const NS = "peak-hours"

		/** First UTC minute of the off-peak window (16:30 UTC). */
		const OFF_PEAK_START_UTC_MINUTES = 16 * 60 + 30

		/** First UTC minute back at peak rate (00:30 UTC). */
		const OFF_PEAK_END_UTC_MINUTES = 30

		/** Discount label shown in the tooltip; DeepSeek's published off-peak rate is 50% off. */
		const OFF_PEAK_DISCOUNT = "50%"

		/** How often the badge recomputes the active window and the countdown. */
		const TICK_MS = 10_000

		/** UTC minute of day for a Date (0 = 00:00 UTC). */
		function utcMinuteOfDay(date) {
			return date.getUTCHours() * 60 + date.getUTCMinutes()
		}

		/** Whether the off-peak (discounted) window covers this instant. */
		function isOffPeak(date) {
			const minute = utcMinuteOfDay(date)
			return minute >= OFF_PEAK_START_UTC_MINUTES || minute < OFF_PEAK_END_UTC_MINUTES
		}

		/**
		 * Next instant at which the active window changes.
		 * @param date - reference instant.
		 * @returns the boundary instant and the window that starts there.
		 */
		function nextTransition(date) {
			if (isOffPeak(date)) {
				const end = new Date(date.getTime())
				end.setUTCHours(Math.floor(OFF_PEAK_END_UTC_MINUTES / 60), OFF_PEAK_END_UTC_MINUTES % 60, 0, 0)
				if (end.getTime() <= date.getTime()) end.setUTCDate(end.getUTCDate() + 1)
				return { at: end, offPeak: false }
			}
			const start = new Date(date.getTime())
			start.setUTCHours(Math.floor(OFF_PEAK_START_UTC_MINUTES / 60), OFF_PEAK_START_UTC_MINUTES % 60, 0, 0)
			if (start.getTime() <= date.getTime()) start.setUTCDate(start.getUTCDate() + 1)
			return { at: start, offPeak: true }
		}

		/** Compact remaining time: "3h 12m", "12m", "48s". */
		function formatSpan(ms) {
			const total = Math.max(0, Math.round(ms / 1000))
			const hours = Math.floor(total / 3600)
			const minutes = Math.floor((total % 3600) / 60)
			if (hours > 0) return `${hours}h ${minutes}m`
			if (minutes > 0) return `${minutes}m`
			return `${total % 60}s`
		}

		/** Local wall-clock label for one UTC boundary, on today's date. */
		const wallClock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" })

		/** UTC boundary rendered in the viewer's time zone with its zone abbreviation. */
		const wallClockWithZone = new Intl.DateTimeFormat(undefined, {
			hour: "2-digit",
			minute: "2-digit",
			timeZoneName: "short",
		})

		/** One UTC minute-of-day on today's date, so DST and calendar day match the viewer. */
		function utcMomentOnToday(minuteOfDay) {
			const now = new Date()
			return new Date(Date.UTC(
				now.getUTCFullYear(),
				now.getUTCMonth(),
				now.getUTCDate(),
				Math.floor(minuteOfDay / 60),
				minuteOfDay % 60,
			))
		}

		/** "00:30 – 16:30" style local window label. */
		function localWindow(fromMinute, toMinute) {
			return `${wallClock.format(utcMomentOnToday(fromMinute))} – ${wallClock.format(utcMomentOnToday(toMinute))}`
		}

		/** English copy. */
		const en = {
			"badge.peak": "Peak",
			"badge.offPeak": "Off-peak",
			"tooltip.title.peak": "Peak window — standard DeepSeek rates",
			"tooltip.title.offPeak": "Off-peak window — discounted DeepSeek rates",
			"tooltip.windows": "Peak {peak} · off-peak {offPeak} (your local time)",
			"tooltip.next": "Switches at {target} · in {remaining}",
			"tooltip.policy": "Based on DeepSeek's published off-peak policy: 16:30–00:30 UTC daily, {discount} off.",
			"aria": "DeepSeek pricing: {state}, {remaining} until {target}",
		}

		/** Simplified Chinese copy. */
		const zh = {
			"badge.peak": "高峰",
			"badge.offPeak": "低谷",
			"tooltip.title.peak": "高峰时段 — DeepSeek 标准价格",
			"tooltip.title.offPeak": "低谷时段 — DeepSeek 折扣价格",
			"tooltip.windows": "高峰 {peak} · 低谷 {offPeak}（本地时间）",
			"tooltip.next": "{target} 切换 · 还剩 {remaining}",
			"tooltip.policy": "依据 DeepSeek 低谷时段政策：每日 16:30–00:30（UTC），折扣 {discount}。",
			"aria": "DeepSeek 价格：{state}，距 {target} 还有 {remaining}",
		}
		const h = React.createElement

		/**
		 * Composer chip: current pricing window plus countdown to the next switch.
		 * @param props - localized translator supplied by the slot renderer.
		 */
		function PeakHoursBadge({ t }) {
			const [now, setNow] = React.useState(() => new Date())

			React.useEffect(() => {
				const timer = window.setInterval(() => setNow(new Date()), TICK_MS)
				return () => window.clearInterval(timer)
			}, [])

			const offPeak = isOffPeak(now)
			const next = nextTransition(now)
			const remaining = formatSpan(next.at.getTime() - now.getTime())
			const state = offPeak ? t("badge.offPeak") : t("badge.peak")
			const target = wallClockWithZone.format(next.at)
			const tooltip = [
				offPeak ? t("tooltip.title.offPeak") : t("tooltip.title.peak"),
				t("tooltip.windows", {
					peak: localWindow(OFF_PEAK_END_UTC_MINUTES, OFF_PEAK_START_UTC_MINUTES),
					offPeak: localWindow(OFF_PEAK_START_UTC_MINUTES, OFF_PEAK_END_UTC_MINUTES),
				}),
				t("tooltip.next", { target, remaining }),
				t("tooltip.policy", { discount: OFF_PEAK_DISCOUNT }),
			].join("\n")

			return h(Tooltip, { label: tooltip, side: "bottom", maxWidth: 360 },
				h("span", {
					"data-peak-hours": offPeak ? "off-peak" : "peak",
					tabIndex: 0,
					"aria-label": t("aria", { state, remaining, target }),
					style: { display: "inline-flex", alignItems: "center", cursor: "default" },
				}, h(Tag, { tone: offPeak ? "success" : "warning" },
					ClockIcon === null ? null : h(ClockIcon, { size: 12 }),
					ClockIcon === null ? null : " ",
					state,
					" · ",
					remaining,
				)),
			)
		}

		/** Browser services this plugin needs before it may run. */
		const inject = ["slots", "locale"]

		/**
		 * Register the dictionaries and the composer chip.
		 * @param ctx - browser plugin context owning slots and locale.
		 */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { en, zh }), "peak-hours: dictionaries")
			ctx.slots.inject("conversation.input.right", () => ctx.slots.register({
				name: "conversation.input.right",
				id: "peak-hours",
				order: 10,
				locale: NS,
			}, PeakHoursBadge))
		}

		const module = { exports: {} }
		module.exports.apply = apply
		module.exports.inject = inject
		// Exposed for the offline tests; the client loader ignores extras.
		module.exports.__internals = {
			isOffPeak,
			nextTransition,
			formatSpan,
			utcMinuteOfDay,
			en,
			zh,
			OFF_PEAK_START_UTC_MINUTES,
			OFF_PEAK_END_UTC_MINUTES,
			TICK_MS,
		}
		return module.exports
	},
})
