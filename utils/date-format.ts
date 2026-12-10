import {
	type CalendarDate,
	DateFormatter,
	getLocalTimeZone,
	now,
	type Time,
	toCalendarDate,
	toTime,
	type ZonedDateTime,
} from '@internationalized/date';

import { Datetime, type Day } from './datetime';

const LOCALE = 'en-GB';

const FullDateFormatter = new DateFormatter(LOCALE, {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
});

const ShortDateFormatter = new DateFormatter(LOCALE, {
	day: 'numeric',
	month: 'short',
});

const NumFormatter = new DateFormatter(LOCALE, {
	day: '2-digit',
	month: '2-digit',
	year: 'numeric',
});

const MonthFormatter = new DateFormatter(LOCALE, {
	month: 'short',
	year: '2-digit',
});

const pad = (num: number, len: number): string =>
	isNaN(num) ? '0'.repeat(len) : num.toString().padStart(len, '0');

const inZone = (date: CalendarDate, formatter: DateFormatter): string =>
	formatter.format(date.toDate(getLocalTimeZone()));

/** 12-hour clock with minutes, e.g. "2:00pm". */
const clock12 = (time: Time): string =>
	`${time.hour % 12 || 12}:${pad(time.minute, 2)}${time.hour < 12 ? 'am' : 'pm'}`;

/** Turns a date or time into a display string — a plain object of functions (a Library, same
 *  pattern as `Format`/`Normalize`), not a service: pure output formatting, no I/O. The `local*`
 *  functions render in the viewer's timezone (the stored `timezone`, else the browser's local
 *  zone), so call them from client code unless a `timezone` is passed. */
export const DateFormat = {
	/** @example "05/10/2023 14:30:00" */
	absolute(datetime: ZonedDateTime): string {
		return `${DateFormat.dateNum(toCalendarDate(datetime))} ${DateFormat.timeFull(toTime(datetime))}`;
	},

	/** @example "5 Oct 2023" */
	dateFull(date: CalendarDate): string {
		return inZone(date, FullDateFormatter);
	},

	/** @example "2023-10-05" */
	dateISO(date: CalendarDate): string {
		return date.toString();
	},

	/** @example "05/10/2023" */
	dateNum(date: CalendarDate): string {
		return inZone(date, NumFormatter);
	},

	/** @example "5 Oct" */
	dateShort(date: CalendarDate): string {
		return inZone(date, ShortDateFormatter);
	},

	/** @example "5 Oct 2023, 14:30" */
	dateTime(datetime: ZonedDateTime): string {
		return `${DateFormat.dateFull(toCalendarDate(datetime))}, ${DateFormat.time(toTime(datetime))}`;
	},

	/** Full local date plus whole days since the instant, for "created on {date} · {daysAgo}d ago". */
	dateWithDaysAgo(zdt: ZonedDateTime): { date: string; daysAgo: number } {
		return { date: DateFormat.localDateFull(zdt), daysAgo: Datetime.daysSince(zdt) };
	},

	/**
	 * Day heading for a list of events: "Today", else the weekday and date, with the year only when
	 * it isn't this year. Calendar days in the viewer's timezone, so "Today" follows the viewer's midnight.
	 * @example "Today", "Sunday 6 Dec", "Tuesday 16 Dec 2025"
	 */
	dayLabel(zdt: ZonedDateTime, from: ZonedDateTime = now(getLocalTimeZone())): string {
		const date = toCalendarDate(Datetime.inViewerZone(zdt));
		const today = toCalendarDate(Datetime.inViewerZone(from));
		if (date.compare(today) === 0) return 'Today';
		const month = DateFormat.dateShort(date).split(' ')[1];
		const year = date.year === today.year ? '' : ` ${date.year}`;
		return `${Datetime.getDayOfDate(date)} ${date.day} ${month}${year}`;
	},

	/** @example "Mon" */
	dayShort(day: Day): string {
		return day.slice(0, 3);
	},

	/** @example "5 Oct 2023" in the viewer's timezone. */
	localDateFull(zdt: ZonedDateTime, timezone?: string): string {
		return DateFormat.dateFull(toCalendarDate(Datetime.inViewerZone(zdt, timezone)));
	},

	/** @example "05/10/2023" in the viewer's timezone. */
	localDateNum(zdt: ZonedDateTime): string {
		return DateFormat.dateNum(toCalendarDate(Datetime.inViewerZone(zdt)));
	},

	/** @example "05/10/2023 14:30:00" in the viewer's timezone. */
	localDateTime(zdt: ZonedDateTime, timezone?: string): string {
		return DateFormat.absolute(Datetime.inViewerZone(zdt, timezone));
	},

	/** @example "14:30" in the viewer's timezone. */
	localTime(zdt: ZonedDateTime, timezone?: string): string {
		return DateFormat.time(toTime(Datetime.inViewerZone(zdt, timezone)));
	},

	/** @example "Oct 23" */
	month(date: CalendarDate): string {
		return inZone(date, MonthFormatter);
	},

	/**
	 * The full moment, for a tooltip: weekday, date, year and 12-hour time, in the viewer's timezone.
	 * @example "Sunday 6 Dec 2026, 2:00pm"
	 */
	moment(zdt: ZonedDateTime, timezone?: string): string {
		const local = Datetime.inViewerZone(zdt, timezone);
		const date = toCalendarDate(local);
		const month = DateFormat.dateShort(date).split(' ')[1];
		return `${Datetime.getDayOfDate(date)} ${date.day} ${month} ${date.year}, ${clock12(toTime(local))}`;
	},

	/**
	 * Full-word relative time for a **past** instant: "Just now" (< 1 min), "5 minutes ago",
	 * "1 hour ago", "10 hours ago", "3 days ago"; 30 days or more falls back to the full local date.
	 * Elapsed time is the absolute gap, so the result is timezone-independent. `from` is the "now"
	 * to measure against (injectable for tests).
	 */
	relativeAgo(zdt: ZonedDateTime, from: ZonedDateTime = now(getLocalTimeZone())): string {
		const minutes = Math.floor(from.compare(zdt) / 60_000);
		if (minutes < 1) return 'Just now';
		if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
		const days = Math.floor(hours / 24);
		if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
		return DateFormat.localDateFull(zdt);
	},

	/**
	 * Compact relative time for a **past** instant: "Just now" (< 1 min), "5m" (< 1 h), "3h" (< 1 day),
	 * "Yesterday" (exactly 1 day), then "4d". Elapsed time is the absolute gap, so it is timezone-independent.
	 */
	relativeShort(zdt: ZonedDateTime): string {
		const minutes = Math.floor(now(getLocalTimeZone()).compare(zdt) / 60_000);
		if (minutes < 1) return 'Just now';
		if (minutes < 60) return `${minutes}m`;
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return `${hours}h`;
		const days = Math.floor(hours / 24);
		if (days === 1) return 'Yesterday';
		return `${days}d`;
	},

	/** @example "14:30" */
	time(time: Time): string {
		return `${pad(time.hour, 2)}:${pad(time.minute, 2)}`;
	},

	/** The end time of a slot, as `time`. */
	timeEnd(timeStart: Time, durationMinutes: number): string {
		return DateFormat.time(timeStart.add({ minutes: durationMinutes }));
	},

	/** @example "14:30:05" */
	timeFull(time: Time): string {
		return `${pad(time.hour, 2)}:${pad(time.minute, 2)}:${pad(time.second, 2)}`;
	},

	/** @example "Mon" */
	weekdayShort(date: CalendarDate): string {
		return DateFormat.dayShort(Datetime.getDayOfDate(date));
	},

	/** @example "Mon 31" */
	weekdayDay(date: CalendarDate): string {
		return `${DateFormat.weekdayShort(date)} ${date.day}`;
	},
};
