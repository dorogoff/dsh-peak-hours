/**
 * Peak-hours badge, browser half.
 *
 * Registers one list entry into the composer toolbar (`conversation.input.right`)
 * that shows whether DeepSeek peak or off-peak pricing currently applies, plus a
 * countdown to the next switch. Hovering (or focusing) the chip shows the full
 * window in the user's local time.
 *
 * The schedule follows DeepSeek's published pricing policy:
 * peak is 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday, excluding Chinese
 * public holidays. Every other hour is off-peak, including weekends and those
 * holidays in full. Off-peak is half the peak rate.
 * Holiday dates are the State Council 放假 days (not weekend makeup workdays):
 * 国办发明电〔2025〕7号 for 2026 and 国办发明电〔2026〕10号 for 2027.
 * Change the constants here if the policy differs; the package ships no build
 * step, so this file IS the delivered bundle.
 */
window.__ModuleLoader__.load({
	id: "@local/dsh-peak-hours",
	factory: (require) => {
		const React = require("react")
		const primitives = require("@deepseek-ai/dsh-client-ui-primitives")
		const { Tag } = primitives
		const ClockIcon = primitives.IconClockOutlineRegular ?? null

		/** Locale namespace owned by this plugin. */
		const NS = "peak-hours"

		/**
		 * Peak windows as UTC minute-of-day, half-open: [01:00, 04:00) and [06:00, 10:00).
		 * @type {Array<[number, number]>}
		 */
		const PEAK_WINDOWS_UTC = [
			[1 * 60, 4 * 60],
			[6 * 60, 10 * 60],
		]

		/**
		 * Inclusive UTC date ranges of Chinese public holidays (放假).
		 * Makeup workdays (调休上班) stay ordinary weekends, so they stay off-peak.
		 */
		const CN_PUBLIC_HOLIDAY_RANGES = [
			["2026-01-01", "2026-01-03"],
			["2026-02-15", "2026-02-23"],
			["2026-04-04", "2026-04-06"],
			["2026-05-01", "2026-05-05"],
			["2026-06-19", "2026-06-21"],
			["2026-09-25", "2026-09-27"],
			["2026-10-01", "2026-10-07"],
			["2027-01-01", "2027-01-03"],
			["2027-02-05", "2027-02-13"],
			["2027-04-03", "2027-04-05"],
			["2027-05-01", "2027-05-05"],
			["2027-06-09", "2027-06-09"],
			["2027-09-15", "2027-09-15"],
			["2027-10-01", "2027-10-07"],
		]

		/** Discount label shown in the tooltip; published off-peak rates are half of peak. */
		const OFF_PEAK_DISCOUNT = "50%"

		/** How often the badge recomputes the active window and the countdown. */
		const TICK_MS = 10_000

		/** How many UTC days ahead to search for the next peak start. */
		const TRANSITION_HORIZON_DAYS = 21

		/** UTC calendar key, `YYYY-MM-DD`. */
		function utcDateKey(date) {
			const month = String(date.getUTCMonth() + 1).padStart(2, "0")
			const day = String(date.getUTCDate()).padStart(2, "0")
			return `${date.getUTCFullYear()}-${month}-${day}`
		}

		/** Expand inclusive `YYYY-MM-DD` ranges into a set of UTC date keys. */
		function holidaySet(ranges) {
			const days = new Set()
			for (const [start, end] of ranges) {
				const cursor = new Date(`${start}T00:00:00Z`)
				const last = new Date(`${end}T00:00:00Z`)
				while (cursor.getTime() <= last.getTime()) {
					days.add(utcDateKey(cursor))
					cursor.setUTCDate(cursor.getUTCDate() + 1)
				}
			}
			return days
		}

		/** Chinese public-holiday dates, UTC calendar days (same civil date as Beijing during peak hours). */
		const CN_PUBLIC_HOLIDAYS = holidaySet(CN_PUBLIC_HOLIDAY_RANGES)

		/** UTC minute of day for a Date (0 = 00:00 UTC). */
		function utcMinuteOfDay(date) {
			return date.getUTCHours() * 60 + date.getUTCMinutes()
		}

		/** Monday–Friday in UTC. Peak hours share the Beijing civil date, so the weekday matches. */
		function isWeekday(date) {
			const day = date.getUTCDay()
			return day >= 1 && day <= 5
		}

		/** Whether this UTC date is a published Chinese public holiday. */
		function isChinesePublicHoliday(date) {
			return CN_PUBLIC_HOLIDAYS.has(utcDateKey(date))
		}

		/** Whether standard (peak) rates apply at this instant. */
		function isPeak(date) {
			if (!isWeekday(date) || isChinesePublicHoliday(date)) return false
			const minute = utcMinuteOfDay(date)
			return PEAK_WINDOWS_UTC.some(([start, end]) => minute >= start && minute < end)
		}

		/** Whether the off-peak (half-price) rate covers this instant. */
		function isOffPeak(date) {
			return !isPeak(date)
		}

		/** Same UTC date as `date`, at an exact hour and minute, seconds cleared. */
		function atUtcHour(date, hour) {
			const next = new Date(date.getTime())
			next.setUTCHours(hour, 0, 0, 0)
			return next
		}

		/**
		 * Next instant at which the active window changes.
		 * @param date - reference instant.
		 * @returns the boundary instant and whether the window that starts there is off-peak.
		 */
		function nextTransition(date) {
			if (isPeak(date)) {
				const minute = utcMinuteOfDay(date)
				const endHour = minute < PEAK_WINDOWS_UTC[0][1] ? 4 : 10
				return { at: atUtcHour(date, endHour), offPeak: true }
			}
			for (let day = 0; day < TRANSITION_HORIZON_DAYS; day += 1) {
				const probe = new Date(Date.UTC(
					date.getUTCFullYear(),
					date.getUTCMonth(),
					date.getUTCDate() + day,
				))
				if (!isWeekday(probe) || isChinesePublicHoliday(probe)) continue
				for (const [start] of PEAK_WINDOWS_UTC) {
					const at = atUtcHour(probe, start / 60)
					if (at.getTime() > date.getTime()) return { at, offPeak: false }
				}
			}
			const fallback = new Date(date.getTime() + TRANSITION_HORIZON_DAYS * 24 * 60 * 60 * 1000)
			return { at: fallback, offPeak: false }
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

		/** "01:00 – 04:00" style local window label. */
		function localWindow(fromMinute, toMinute) {
			return `${wallClock.format(utcMomentOnToday(fromMinute))} – ${wallClock.format(utcMomentOnToday(toMinute))}`
		}

		/** English copy. */
		const en = {
			"badge.peak": "Peak",
			"badge.offPeak": "Off-peak",
			"tooltip.title.peak": "Peak window — standard DeepSeek rates",
			"tooltip.title.offPeak": "Off-peak window — discounted DeepSeek rates",
			"tooltip.windows": "Peak {first} and {second} (your local time), Monday–Friday",
			"tooltip.next": "Switches at {target} · in {remaining}",
			"tooltip.policy": "Off-peak is half price ({discount} off). Weekends and Chinese public holidays are off-peak all day.",
			"aria": "DeepSeek pricing: {state}, {remaining} until {target}",
		}

		/** Simplified Chinese copy. */
		const zh = {
			"badge.peak": "高峰",
			"badge.offPeak": "低谷",
			"tooltip.title.peak": "高峰时段 — DeepSeek 标准价格",
			"tooltip.title.offPeak": "低谷时段 — DeepSeek 折扣价格",
			"tooltip.windows": "高峰 {first}、{second}（本地时间），周一至周五",
			"tooltip.next": "{target} 切换 · 还剩 {remaining}",
			"tooltip.policy": "低谷为高峰价格的一半（优惠 {discount}）。周末和中国法定节假日全天低谷。",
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
					first: localWindow(PEAK_WINDOWS_UTC[0][0], PEAK_WINDOWS_UTC[0][1]),
					second: localWindow(PEAK_WINDOWS_UTC[1][0], PEAK_WINDOWS_UTC[1][1]),
				}),
				t("tooltip.next", { target, remaining }),
				t("tooltip.policy", { discount: OFF_PEAK_DISCOUNT }),
			].join("\n")

			const anchorRef = React.useRef(null)
			const [open, setOpen] = React.useState(false)

			// the host tooltip is position:fixed but mounts at its static spot first.
			// on a long session that spot is past the bottom of the viewport, so the
			// page grows a scrollbar, the chip leaves the pointer, and the bubble closes.
			React.useLayoutEffect(() => {
				if (!open) return undefined
				const tip = document.createElement("div")
				tip.setAttribute("role", "tooltip")
				tip.textContent = tooltip
				Object.assign(tip.style, {
					position: "fixed",
					left: "0px",
					top: "0px",
					transform: "translate(-50%, -100%)",
					maxWidth: "min(360px, calc(100vw - 24px))",
					zIndex: "1100",
					pointerEvents: "none",
					whiteSpace: "pre-line",
					boxSizing: "border-box",
					padding: "3px 7px",
					borderRadius: "var(--dsw-radius-sm, 4px)",
					background: "var(--dsw-alias-tooltip-bg, #333)",
					color: "var(--dsw-static-neutral-bluish-00, #fff)",
					fontSize: "13px",
					lineHeight: "20px",
					overflowWrap: "break-word",
				})
				const place = () => {
					const anchor = anchorRef.current
					if (anchor === null) return
					const rect = anchor.getBoundingClientRect()
					const margin = 12
					const half = tip.offsetWidth / 2
					const center = Math.min(
						Math.max(rect.left + rect.width / 2, margin + half),
						window.innerWidth - margin - half,
					)
					tip.style.left = `${center}px`
					tip.style.top = `${rect.top - 8}px`
				}
				document.body.appendChild(tip)
				place()
				window.addEventListener("resize", place)
				window.addEventListener("scroll", place, true)
				return () => {
					window.removeEventListener("resize", place)
					window.removeEventListener("scroll", place, true)
					tip.remove()
				}
			}, [open, tooltip])

			return h("span", {
				ref: anchorRef,
				"data-peak-hours": offPeak ? "off-peak" : "peak",
				tabIndex: 0,
				"aria-label": t("aria", { state, remaining, target }),
				onPointerEnter: () => setOpen(true),
				onPointerLeave: () => setOpen(false),
				onFocus: () => setOpen(true),
				onBlur: () => setOpen(false),
				style: { display: "inline-flex", alignItems: "center", cursor: "default" },
			}, h(Tag, { tone: offPeak ? "success" : "warning" },
				ClockIcon === null ? null : h(ClockIcon, { size: 12 }),
				ClockIcon === null ? null : " ",
				state,
				" · ",
				remaining,
			))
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
			isPeak,
			isChinesePublicHoliday,
			nextTransition,
			formatSpan,
			utcMinuteOfDay,
			en,
			zh,
			PEAK_WINDOWS_UTC,
			CN_PUBLIC_HOLIDAYS,
			OFF_PEAK_DISCOUNT,
			TICK_MS,
		}
		return module.exports
	},
})
