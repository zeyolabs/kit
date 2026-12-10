import {
	CalendarDate,
	type DateDuration,
	fromDate,
	getDayOfWeek,
	getLocalTimeZone,
	now,
	parseDate,
	startOfMonth,
	Time,
	toCalendarDate,
	today,
	toZoned,
	type ZonedDateTime,
} from '@internationalized/date';

const DEFAULT_LOCALE = 'en-GB';

// Day of the week

export const Days = [
	'Monday',
	'Tuesday',
	'Wednesday',
	'Thursday',
	'Friday',
	'Saturday',
	'Sunday',
] as const;
export type Day = (typeof Days)[number];

export const DayIndex: Record<Day, number> = Object.fromEntries(
	Days.map((day, index) => [day, index])
) as Record<Day, number>;

// Date functions local to a timezone
export class LocalDateF {
	constructor(private readonly timezone: string) {}

	/** @returns The age in years, or -1 (logged) when `dob` is in the future. */
	ageFromDob(dob: CalendarDate): number {
		const todayDate = this.today();

		if (todayDate.compare(dob) < 0) {
			console.error(`Date of birth is in the future: ${dob.toString()}`);
			return -1;
		}

		let years = todayDate.year - dob.year;
		const monthDiff = todayDate.month - dob.month;
		const dayDiff = todayDate.day - dob.day;

		if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) years--;

		return years;
	}

	/** Whether `date` is today or up to `duration` before it. */
	dateWithin(date: CalendarDate, duration: DateDuration): boolean {
		return datesWithin(date, this.today(), duration);
	}

	isDateToday(date: CalendarDate): boolean {
		return this.today().compare(date) === 0;
	}

	/** @returns The current date and time. */
	now(): ZonedDateTime {
		return now(this.timezone);
	}

	/** @returns The current date. */
	today(): CalendarDate {
		return today(this.timezone);
	}
}

export const SERVER_TIME_ZONE = 'Europe/London';
export const SERVER_LOCALE = 'en-GB';

// Date functions local to server time zone
export const ServerDt = new LocalDateF(SERVER_TIME_ZONE);

/** Gets the day index of the date */
function getDayIndexOfDate(date: CalendarDate): number {
	// Always start 0 on Monday
	return getDayOfWeek(date, DEFAULT_LOCALE, 'mon');
}

/**
 * Gets the day of the week for a given date.
 * @param date - The date to get the day of the week for.
 * @returns The day of the week
 */
function getDayOfDate(date: CalendarDate): Day {
	return Days[getDayIndexOfDate(date)];
}

function isDateDay(date: CalendarDate, dayOfWeek: Day): boolean {
	return getDayOfDate(date) === dayOfWeek;
}

/** Boundaries touching is not an overlap. */
function checkOverlap(start1: Time, end1: Time, start2: Time, end2: Time): boolean {
	return start1.compare(end2) < 0 && start2.compare(end1) < 0;
}

/** Whether `date2` is on or after `date1` and within `duration` of it, inclusive. */
function datesWithin(date1: CalendarDate, date2: CalendarDate, duration: DateDuration): boolean {
	if (date1.compare(date2) > 0) return false;
	return date1.add(duration).compare(date2) >= 0;
}

/** The most recent `dayOfWeek` on or before `startDate`. */
function getLastDateOfDay(dayOfWeek: Day, startDate: CalendarDate): CalendarDate {
	const dayIndex = DayIndex[dayOfWeek];
	const startIndex = getDayIndexOfDate(startDate);
	if (startIndex === dayIndex) return startDate;
	return startDate.subtract({ days: (startIndex + 7 - dayIndex) % 7 });
}

/** `count` weekly dates of `dayOfWeek` ending on or before `startDate`, oldest first. */
function getLastDatesOfDay(dayOfWeek: Day, count: number, startDate: CalendarDate): CalendarDate[] {
	if (count < 1) return [];
	const latestDate = getLastDateOfDay(dayOfWeek, startDate);
	return Array.from({ length: count }, (_, i) => latestDate.subtract({ weeks: count - 1 - i }));
}

/** The first day of each of the last `count` months up to `startDate`'s, oldest first. */
function getLastMonths(count: number, startDate: CalendarDate): CalendarDate[] {
	if (count < 1) return [];
	const latestDate = startOfMonth(startDate);
	return Array.from({ length: count }, (_, i) => latestDate.subtract({ months: count - 1 - i }));
}

/** The next `dayOfWeek` on or after `startDate`. */
function getNextDateOfDay(dayOfWeek: Day, startDate: CalendarDate): CalendarDate {
	const dayIndex = DayIndex[dayOfWeek];
	const startIndex = getDayIndexOfDate(startDate);
	if (startIndex === dayIndex) return startDate;
	return startDate.add({ days: (dayIndex - startIndex + 7) % 7 });
}

const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;

/** Whole weeks between two dates, whichever comes first. */
function dateDiffWeeks(date1: CalendarDate, date2: CalendarDate): number {
	const diffMs = Math.abs(date2.toDate('UTC').getTime() - date1.toDate('UTC').getTime());
	return Math.floor(diffMs / MS_PER_WEEK);
}

/** Rebuilds a date from a `$state.snapshot`, which drops the class. */
function unfreezeDate(raw: { day: number; month: number; year: number }): CalendarDate {
	return new CalendarDate(raw.year, raw.month, raw.day);
}

function unfreezeTime(raw: {
	hour: number;
	millisecond: number;
	minute: number;
	second: number;
}): Time {
	return new Time(raw.hour, raw.minute, raw.second, raw.millisecond);
}

// An absolute instant re-zoned into a viewer's timezone. Without `timezone`, call from client
// code only: `getLocalTimeZone()` reads the current runtime's zone, so server-side it resolves to
// the server zone. The apps that display these are `ssr: false`, so that default always runs in
// the browser. Server-rendered content with no browser to detect from (e.g. an email) must pass
// the viewer's stored `user.timezone` explicitly.
const inViewerZone = (zdt: ZonedDateTime, timezone?: string): ZonedDateTime =>
	fromDate(zdt.toDate(), timezone ?? getLocalTimeZone());

/** Whole days from `zdt` (a past instant) to today, in the viewer's timezone (clamped ≥ 0). */
const daysSince = (zdt: ZonedDateTime): number =>
	Math.max(0, today(getLocalTimeZone()).compare(toCalendarDate(inViewerZone(zdt))));

/** Whole days from today to `zdt` (a future instant), in the viewer's timezone (clamped ≥ 0). */
const daysUntil = (zdt: ZonedDateTime): number =>
	Math.max(0, toCalendarDate(inViewerZone(zdt)).compare(today(getLocalTimeZone())));

/** `from`, pulled forward so the inclusive `from`→`to` range spans at most `maxDays` days.
 *  A range already within the limit comes back unchanged. */
const clampSpanStart = (from: CalendarDate, to: CalendarDate, maxDays: number): CalendarDate =>
	to.compare(from) > maxDays ? to.subtract({ days: maxDays }) : from;

/** A ClickHouse DateTime, returned as epoch seconds (the `unix_timestamp` output format), as a ZonedDateTime. */
const zonedFromUnixSeconds = (seconds: number): ZonedDateTime =>
	fromDate(new Date(seconds * 1000), SERVER_TIME_ZONE);

/** A raw Postgres `timestamptz` string, as returned by a raw `ctx.db.execute(sql\`...\`)` select
 *  (bypassing the `absoluteDateTime` custom type's own driver conversion), as a ZonedDateTime. */
const zonedFromPgTimestamp = (s: string): ZonedDateTime => fromDate(new Date(s), SERVER_TIME_ZONE);

/** Domain → wire: a ZonedDateTime as epoch seconds, for CH inserts / query params only. */
const toUnixSeconds = (zdt: ZonedDateTime): number => Math.floor(zdt.toDate().getTime() / 1000);

/** Domain → wire: a CalendarDate at server-tz start-of-day, as epoch seconds (CH DateTime query param). */
const dayStartUnix = (date: CalendarDate): number => toUnixSeconds(toZoned(date, SERVER_TIME_ZONE));

/** Epoch milliseconds (e.g. Gmail `internalDate`) as a ZonedDateTime. */
const zonedFromUnixMillis = (millis: number): ZonedDateTime =>
	fromDate(new Date(millis), SERVER_TIME_ZONE);

/** Domain → wire: a ZonedDateTime as epoch milliseconds (e.g. an HTTP JSON boundary). */
const toUnixMillis = (zdt: ZonedDateTime): number => zdt.toDate().getTime();

/**
 * A ClickHouse `Date` column ("YYYY-MM-DD") as a CalendarDate. Null/empty and the `1970-01-01`
 * zero-date sentinel (CH's null-Date placeholder) map to `null`.
 */
const calendarFromChDate = (s: null | string | undefined): CalendarDate | null =>
	s && s !== '1970-01-01' ? parseDate(s) : null;

/** Date and time maths plus wire-format conversion — a plain object of functions (a Library, same
 *  pattern as `Crypto`/`Schema`/`Normalize`), not a service: pure functions, no I/O. Turning a date
 *  into a display string is `DateFormat`. `ServerDt` (above) is a tiny library of its own already —
 *  `now()`/`today()` in the server timezone — so it stays a standalone export rather than folding in here. */
export const Datetime = {
	calendarFromChDate,
	checkOverlap,
	clampSpanStart,
	dateDiffWeeks,
	datesWithin,
	daysSince,
	dayStartUnix,
	daysUntil,
	getDayIndexOfDate,
	getDayOfDate,
	getLastDateOfDay,
	getLastDatesOfDay,
	getLastMonths,
	getNextDateOfDay,
	inViewerZone,
	isDateDay,
	toUnixMillis,
	toUnixSeconds,
	unfreezeDate,
	unfreezeTime,
	zonedFromPgTimestamp,
	zonedFromUnixMillis,
	zonedFromUnixSeconds,
};
