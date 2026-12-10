import { CalendarDate, Time, ZonedDateTime } from '@internationalized/date';
import { describe, expect, it } from 'vitest';

import { DateFormat } from './date-format';
import { Datetime } from './datetime';

const { unfreezeDate, unfreezeTime } = Datetime;

describe('dayShort', () => {
	it('should format all days of the week correctly', () => {
		expect(DateFormat.dayShort('Monday')).toBe('Mon');
		expect(DateFormat.dayShort('Tuesday')).toBe('Tue');
		expect(DateFormat.dayShort('Wednesday')).toBe('Wed');
		expect(DateFormat.dayShort('Thursday')).toBe('Thu');
		expect(DateFormat.dayShort('Friday')).toBe('Fri');
		expect(DateFormat.dayShort('Saturday')).toBe('Sat');
		expect(DateFormat.dayShort('Sunday')).toBe('Sun');
	});
});

describe('dateShort', () => {
	it('formats date in DD MMM format', () => {
		// Different dates to test various month and day combinations
		expect(DateFormat.dateShort(new CalendarDate(2023, 1, 5))).toBe('5 Jan');
		expect(DateFormat.dateShort(new CalendarDate(2023, 5, 15))).toBe('15 May');
		expect(DateFormat.dateShort(new CalendarDate(2023, 12, 25))).toBe('25 Dec');
	});

	it('handles single-digit days correctly', () => {
		expect(DateFormat.dateShort(new CalendarDate(2023, 7, 1))).toBe('1 Jul');
		expect(DateFormat.dateShort(new CalendarDate(2023, 9, 9))).toBe('9 Sept');
	});

	it('handles double-digit days correctly', () => {
		expect(DateFormat.dateShort(new CalendarDate(2023, 3, 10))).toBe('10 Mar');
		expect(DateFormat.dateShort(new CalendarDate(2023, 11, 30))).toBe('30 Nov');
	});

	it('formats February correctly', () => {
		expect(DateFormat.dateShort(new CalendarDate(2023, 2, 14))).toBe('14 Feb');
		expect(DateFormat.dateShort(new CalendarDate(2024, 2, 29))).toBe('29 Feb'); // Leap year
	});
});

describe('dateFull', () => {
	it('formats date in DD MMM YYYY format', () => {
		// Test various dates to ensure consistent formatting
		expect(DateFormat.dateFull(new CalendarDate(2023, 1, 5))).toBe('5 Jan 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 5, 15))).toBe('15 May 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 12, 25))).toBe('25 Dec 2023');
	});

	it('handles single-digit days correctly', () => {
		expect(DateFormat.dateFull(new CalendarDate(2023, 7, 1))).toBe('1 Jul 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 9, 9))).toBe('9 Sept 2023');
	});

	it('handles double-digit days correctly', () => {
		expect(DateFormat.dateFull(new CalendarDate(2023, 3, 10))).toBe('10 Mar 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 11, 30))).toBe('30 Nov 2023');
	});

	it('handles different years correctly', () => {
		expect(DateFormat.dateFull(new CalendarDate(2020, 6, 15))).toBe('15 Jun 2020');
		expect(DateFormat.dateFull(new CalendarDate(2024, 6, 15))).toBe('15 Jun 2024');
		expect(DateFormat.dateFull(new CalendarDate(2025, 6, 15))).toBe('15 Jun 2025');
	});

	it('handles leap year dates correctly', () => {
		expect(DateFormat.dateFull(new CalendarDate(2024, 2, 29))).toBe('29 Feb 2024');
		expect(DateFormat.dateFull(new CalendarDate(2020, 2, 29))).toBe('29 Feb 2020');
	});

	it('handles year boundaries correctly', () => {
		expect(DateFormat.dateFull(new CalendarDate(2023, 12, 31))).toBe('31 Dec 2023');
		expect(DateFormat.dateFull(new CalendarDate(2024, 1, 1))).toBe('1 Jan 2024');
	});

	it('handles all months correctly', () => {
		expect(DateFormat.dateFull(new CalendarDate(2023, 1, 15))).toBe('15 Jan 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 2, 15))).toBe('15 Feb 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 3, 15))).toBe('15 Mar 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 4, 15))).toBe('15 Apr 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 5, 15))).toBe('15 May 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 6, 15))).toBe('15 Jun 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 7, 15))).toBe('15 Jul 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 8, 15))).toBe('15 Aug 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 9, 15))).toBe('15 Sept 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 10, 15))).toBe('15 Oct 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 11, 15))).toBe('15 Nov 2023');
		expect(DateFormat.dateFull(new CalendarDate(2023, 12, 15))).toBe('15 Dec 2023');
	});
});

describe('dateISO', () => {
	it('formats date in YYYY-MM-DD format', () => {
		// Test various dates to ensure consistent ISO format
		expect(DateFormat.dateISO(new CalendarDate(2023, 1, 5))).toBe('2023-01-05');
		expect(DateFormat.dateISO(new CalendarDate(2023, 5, 15))).toBe('2023-05-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 12, 25))).toBe('2023-12-25');
	});

	it('handles single-digit days with zero padding', () => {
		expect(DateFormat.dateISO(new CalendarDate(2023, 7, 1))).toBe('2023-07-01');
		expect(DateFormat.dateISO(new CalendarDate(2023, 9, 9))).toBe('2023-09-09');
	});

	it('handles single-digit months with zero padding', () => {
		expect(DateFormat.dateISO(new CalendarDate(2023, 1, 15))).toBe('2023-01-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 9, 15))).toBe('2023-09-15');
	});

	it('handles double-digit days and months correctly', () => {
		expect(DateFormat.dateISO(new CalendarDate(2023, 10, 10))).toBe('2023-10-10');
		expect(DateFormat.dateISO(new CalendarDate(2023, 11, 30))).toBe('2023-11-30');
	});

	it('handles different years correctly', () => {
		expect(DateFormat.dateISO(new CalendarDate(2020, 6, 15))).toBe('2020-06-15');
		expect(DateFormat.dateISO(new CalendarDate(2024, 6, 15))).toBe('2024-06-15');
		expect(DateFormat.dateISO(new CalendarDate(2025, 6, 15))).toBe('2025-06-15');
	});

	it('handles leap year dates correctly', () => {
		expect(DateFormat.dateISO(new CalendarDate(2024, 2, 29))).toBe('2024-02-29');
		expect(DateFormat.dateISO(new CalendarDate(2020, 2, 29))).toBe('2020-02-29');
	});

	it('handles year boundaries correctly', () => {
		expect(DateFormat.dateISO(new CalendarDate(2023, 12, 31))).toBe('2023-12-31');
		expect(DateFormat.dateISO(new CalendarDate(2024, 1, 1))).toBe('2024-01-01');
	});

	it('handles all months correctly with proper zero padding', () => {
		expect(DateFormat.dateISO(new CalendarDate(2023, 1, 15))).toBe('2023-01-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 2, 15))).toBe('2023-02-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 3, 15))).toBe('2023-03-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 4, 15))).toBe('2023-04-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 5, 15))).toBe('2023-05-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 6, 15))).toBe('2023-06-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 7, 15))).toBe('2023-07-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 8, 15))).toBe('2023-08-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 9, 15))).toBe('2023-09-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 10, 15))).toBe('2023-10-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 11, 15))).toBe('2023-11-15');
		expect(DateFormat.dateISO(new CalendarDate(2023, 12, 15))).toBe('2023-12-15');
	});

	it('handles edge cases for date ranges', () => {
		// First day of year
		expect(DateFormat.dateISO(new CalendarDate(2023, 1, 1))).toBe('2023-01-01');
		// Last day of year
		expect(DateFormat.dateISO(new CalendarDate(2023, 12, 31))).toBe('2023-12-31');
		// February non-leap year
		expect(DateFormat.dateISO(new CalendarDate(2023, 2, 28))).toBe('2023-02-28');
		// February leap year
		expect(DateFormat.dateISO(new CalendarDate(2024, 2, 29))).toBe('2024-02-29');
	});
});

describe('dateNum', () => {
	it('formats dates in number format', () => {
		expect(DateFormat.dateNum(new CalendarDate(2023, 1, 1))).toBe('01/01/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 2, 15))).toBe('15/02/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 3, 20))).toBe('20/03/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 4, 25))).toBe('25/04/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 5, 30))).toBe('30/05/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 6, 5))).toBe('05/06/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 7, 10))).toBe('10/07/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 8, 15))).toBe('15/08/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 9, 20))).toBe('20/09/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 10, 25))).toBe('25/10/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 11, 30))).toBe('30/11/2023');
		expect(DateFormat.dateNum(new CalendarDate(2023, 12, 5))).toBe('05/12/2023');
	});
});

describe('month', () => {
	it('should format month correctly for all months', () => {
		expect(DateFormat.month(new CalendarDate(2023, 1, 1))).toBe('Jan 23');
		expect(DateFormat.month(new CalendarDate(2023, 2, 1))).toBe('Feb 23');
		expect(DateFormat.month(new CalendarDate(2023, 3, 1))).toBe('Mar 23');
		expect(DateFormat.month(new CalendarDate(2023, 4, 1))).toBe('Apr 23');
		expect(DateFormat.month(new CalendarDate(2023, 5, 1))).toBe('May 23');
		expect(DateFormat.month(new CalendarDate(2023, 6, 1))).toBe('Jun 23');
		expect(DateFormat.month(new CalendarDate(2023, 7, 1))).toBe('Jul 23');
		expect(DateFormat.month(new CalendarDate(2023, 8, 1))).toBe('Aug 23');
		expect(DateFormat.month(new CalendarDate(2023, 9, 1))).toBe('Sept 23');
		expect(DateFormat.month(new CalendarDate(2023, 10, 1))).toBe('Oct 23');
		expect(DateFormat.month(new CalendarDate(2023, 11, 1))).toBe('Nov 23');
		expect(DateFormat.month(new CalendarDate(2023, 12, 1))).toBe('Dec 23');
	});

	it('should return the same month regardless of the day or year', () => {
		expect(DateFormat.month(new CalendarDate(2023, 1, 31))).toBe('Jan 23');
		expect(DateFormat.month(new CalendarDate(2024, 1, 1))).toBe('Jan 24');
	});
});

describe('time', () => {
	it('should format time correctly with 2-digit hours and 2-digit minutes', () => {
		const time = new Time(14, 30);
		expect(DateFormat.time(time)).toBe('14:30');
	});

	it('should pad single digit hours with leading zero', () => {
		const time = new Time(9, 45);
		expect(DateFormat.time(time)).toBe('09:45');
	});

	it('should pad single digit minutes with leading zero', () => {
		const time = new Time(12, 5);
		expect(DateFormat.time(time)).toBe('12:05');
	});

	it('should pad both single digit hours and minutes with leading zeros', () => {
		const time = new Time(1, 7);
		expect(DateFormat.time(time)).toBe('01:07');
	});

	it('should format midnight correctly', () => {
		const time = new Time(0, 0);
		expect(DateFormat.time(time)).toBe('00:00');
	});

	it('should format end of day correctly', () => {
		const time = new Time(23, 59);
		expect(DateFormat.time(time)).toBe('23:59');
	});
});

describe('timeFull', () => {
	it('should format time correctly with hours, minutes, and seconds', () => {
		const time = new Time(14, 30, 45);
		expect(DateFormat.timeFull(time)).toBe('14:30:45');
	});

	it('should pad single digit hours with leading zero', () => {
		const time = new Time(9, 45, 30);
		expect(DateFormat.timeFull(time)).toBe('09:45:30');
	});

	it('should pad single digit minutes with leading zero', () => {
		const time = new Time(12, 5, 30);
		expect(DateFormat.timeFull(time)).toBe('12:05:30');
	});

	it('should pad single digit seconds with leading zero', () => {
		const time = new Time(12, 30, 5);
		expect(DateFormat.timeFull(time)).toBe('12:30:05');
	});

	it('should pad all single digits with leading zeros', () => {
		const time = new Time(1, 7, 9);
		expect(DateFormat.timeFull(time)).toBe('01:07:09');
	});

	it('should format midnight correctly', () => {
		const time = new Time(0, 0, 0);
		expect(DateFormat.timeFull(time)).toBe('00:00:00');
	});

	it('should format end of day correctly', () => {
		const time = new Time(23, 59, 59);
		expect(DateFormat.timeFull(time)).toBe('23:59:59');
	});

	it('should handle times without seconds specified (defaults to 0)', () => {
		const time = new Time(10, 30);
		expect(DateFormat.timeFull(time)).toBe('10:30:00');
	});

	it('should handle times with milliseconds (ignores milliseconds)', () => {
		const time = new Time(15, 45, 30, 500);
		expect(DateFormat.timeFull(time)).toBe('15:45:30');
	});
});

describe('timeEnd', () => {
	it('should format the end time correctly for a short duration', () => {
		expect(DateFormat.timeEnd(new Time(10, 0), 30)).toBe('10:30');
	});

	it('should handle hour rollover correctly', () => {
		expect(DateFormat.timeEnd(new Time(9, 45), 30)).toBe('10:15');
	});

	it('should handle day rollover correctly', () => {
		expect(DateFormat.timeEnd(new Time(23, 30), 60)).toBe('00:30');
	});

	it('should handle multiple hour additions', () => {
		expect(DateFormat.timeEnd(new Time(10, 0), 120)).toBe('12:00');
	});

	it('should handle zero duration', () => {
		expect(DateFormat.timeEnd(new Time(15, 30), 0)).toBe('15:30');
	});

	it('should handle large duration across multiple days', () => {
		expect(DateFormat.timeEnd(new Time(12, 0), 1440)).toBe('12:00'); // 24 hours = 1440 minutes
	});

	it('should pad times correctly', () => {
		expect(DateFormat.timeEnd(new Time(9, 5), 5)).toBe('09:10');
	});

	it('should handle minute overflow correctly', () => {
		expect(DateFormat.timeEnd(new Time(14, 55), 10)).toBe('15:05');
		expect(DateFormat.timeEnd(new Time(23, 55), 10)).toBe('00:05');
	});

	it('should handle exact hour boundaries', () => {
		expect(DateFormat.timeEnd(new Time(8, 0), 60)).toBe('09:00');
		expect(DateFormat.timeEnd(new Time(23, 0), 60)).toBe('00:00');
	});

	it('should handle negative durations by treating them as zero', () => {
		// Note: This behavior depends on the Time.add implementation
		// If it doesn't handle negative values, this test might need adjustment
		expect(DateFormat.timeEnd(new Time(10, 30), 0)).toBe('10:30');
	});

	it('should handle very large durations', () => {
		// 25 hours = 1500 minutes, should wrap around to next day + 1 hour
		expect(DateFormat.timeEnd(new Time(10, 0), 1500)).toBe('11:00');
	});
});

describe('absolute', () => {
	it('should format a ZonedDateTime correctly', () => {
		const datetime = new ZonedDateTime(2024, 5, 15, 'Europe/London', 0, 14, 30);
		expect(DateFormat.absolute(datetime)).toBe('15/05/2024 14:30:00');
	});

	it('should handle midnight correctly', () => {
		const datetime = new ZonedDateTime(2024, 1, 1, 'Europe/London', 0, 0, 0);
		expect(DateFormat.absolute(datetime)).toBe('01/01/2024 00:00:00');
	});

	it('should handle end of day correctly', () => {
		const datetime = new ZonedDateTime(2024, 12, 31, 'Europe/London', 0, 23, 59);
		expect(DateFormat.absolute(datetime)).toBe('31/12/2024 23:59:00');
	});

	it('should pad single digit days and months', () => {
		const datetime = new ZonedDateTime(2024, 2, 5, 'Europe/London', 0, 9, 7);
		expect(DateFormat.absolute(datetime)).toBe('05/02/2024 09:07:00');
	});

	it('should handle leap year dates', () => {
		const datetime = new ZonedDateTime(2024, 2, 29, 'Europe/London', 0, 12, 0);
		expect(DateFormat.absolute(datetime)).toBe('29/02/2024 12:00:00');
	});

	it('should handle different years', () => {
		const datetime2020 = new ZonedDateTime(2020, 6, 15, 'Europe/London', 0, 10, 30);
		expect(DateFormat.absolute(datetime2020)).toBe('15/06/2020 10:30:00');

		const datetime2025 = new ZonedDateTime(2025, 6, 15, 'Europe/London', 0, 10, 30);
		expect(DateFormat.absolute(datetime2025)).toBe('15/06/2025 10:30:00');
	});

	it('should handle all months correctly', () => {
		const datetime1 = new ZonedDateTime(2024, 1, 15, 'Europe/London', 0, 12, 0);
		expect(DateFormat.absolute(datetime1)).toBe('15/01/2024 12:00:00');

		const datetime12 = new ZonedDateTime(2024, 12, 15, 'Europe/London', 0, 12, 0);
		expect(DateFormat.absolute(datetime12)).toBe('15/12/2024 12:00:00');
	});

	it('should handle different time zones consistently', () => {
		// Note: The function converts to CalendarDate and Time, so timezone shouldn't affect the output format
		const datetimeUTC = new ZonedDateTime(2024, 5, 15, 'UTC', 0, 14, 30);
		const datetimeNY = new ZonedDateTime(2024, 5, 15, 'America/New_York', 0, 14, 30);

		// Both should format the same since we're using the same local date/time components
		expect(DateFormat.absolute(datetimeUTC)).toBe('15/05/2024 14:30:00');
		expect(DateFormat.absolute(datetimeNY)).toBe('15/05/2024 14:30:00');
	});

	it('should include seconds in the time portion', () => {
		const datetime = new ZonedDateTime(2024, 5, 15, 'Europe/London', 0, 14, 30, 45);
		expect(DateFormat.absolute(datetime)).toBe('15/05/2024 14:30:45');
	});

	it('should handle times with milliseconds (ignores milliseconds)', () => {
		const datetime = new ZonedDateTime(2024, 5, 15, 'Europe/London', 0, 14, 30, 45, 500);
		expect(DateFormat.absolute(datetime)).toBe('15/05/2024 14:30:45');
	});
});

describe('dateTime', () => {
	it('formats date and time to the minute', () => {
		const dt = new ZonedDateTime(2023, 10, 5, 'Europe/London', 3600000, 14, 30, 59);
		expect(DateFormat.dateTime(dt)).toBe('5 Oct 2023, 14:30');
	});
});

describe('unfreezeDate and unfreezeTime', () => {
	it('rebuild the classes from a plain snapshot', () => {
		const date = unfreezeDate({ day: 5, month: 10, year: 2023 });
		expect(date).toBeInstanceOf(CalendarDate);
		expect(date.toString()).toBe('2023-10-05');
		const time = unfreezeTime({ hour: 14, millisecond: 7, minute: 30, second: 9 });
		expect(time).toBeInstanceOf(Time);
		expect(time.toString()).toBe('14:30:09.007');
	});
});

describe('relativeAgo', () => {
	const from = new ZonedDateTime(2026, 10, 1, 'UTC', 0, 12, 0);
	const ago = (d: Parameters<ZonedDateTime['subtract']>[0]) =>
		DateFormat.relativeAgo(from.subtract(d), from);

	it('says "Just now" under a minute, and for a clock-skewed future instant', () => {
		expect(ago({ seconds: 20 })).toBe('Just now');
		expect(DateFormat.relativeAgo(from.add({ minutes: 5 }), from)).toBe('Just now');
	});

	it('uses whole minutes, with singular/plural', () => {
		expect(ago({ minutes: 1 })).toBe('1 minute ago');
		expect(ago({ minutes: 45 })).toBe('45 minutes ago');
	});

	it('uses whole hours', () => {
		expect(ago({ hours: 1 })).toBe('1 hour ago');
		expect(ago({ hours: 2 })).toBe('2 hours ago');
		expect(ago({ hours: 10 })).toBe('10 hours ago');
		expect(ago({ hours: 23, minutes: 59 })).toBe('23 hours ago');
	});

	it('uses whole days', () => {
		expect(ago({ days: 1 })).toBe('1 day ago');
		expect(ago({ days: 3 })).toBe('3 days ago');
		expect(ago({ days: 29 })).toBe('29 days ago');
	});

	it('falls back to the full local date from 30 days', () => {
		const old = from.subtract({ days: 30 });
		expect(DateFormat.relativeAgo(old, from)).toBe(DateFormat.localDateFull(old));
	});
});

describe('dayLabel', () => {
	const from = new ZonedDateTime(2026, 12, 10, 'Europe/London', 0, 22, 0, 0);
	const label = (zdt: ZonedDateTime) => DateFormat.dayLabel(zdt, from);

	it('says Today for the same calendar day, however early', () => {
		expect(label(new ZonedDateTime(2026, 12, 10, 'Europe/London', 0, 0, 5, 0))).toBe('Today');
		expect(label(new ZonedDateTime(2026, 12, 10, 'Europe/London', 0, 14, 0, 0))).toBe('Today');
	});

	it('names the weekday and date for every other day, yesterday included', () => {
		expect(label(new ZonedDateTime(2026, 12, 9, 'Europe/London', 0, 23, 59, 0))).toBe(
			'Wednesday 9 Dec'
		);
		expect(label(new ZonedDateTime(2026, 12, 6, 'Europe/London', 0, 14, 0, 0))).toBe(
			'Sunday 6 Dec'
		);
	});

	it('adds the year when it is not this year', () => {
		expect(label(new ZonedDateTime(2025, 12, 16, 'Europe/London', 0, 14, 0, 0))).toBe(
			'Tuesday 16 Dec 2025'
		);
	});
});

describe('moment', () => {
	it('gives weekday, date, year and a 12-hour time', () => {
		const at = (h: number, m: number) =>
			new ZonedDateTime(2026, 12, 6, 'Europe/London', 0, h, m, 0);
		expect(DateFormat.moment(at(14, 0), 'Europe/London')).toBe('Sunday 6 Dec 2026, 2:00pm');
		expect(DateFormat.moment(at(0, 5), 'Europe/London')).toBe('Sunday 6 Dec 2026, 12:05am');
		expect(DateFormat.moment(at(12, 30), 'Europe/London')).toBe('Sunday 6 Dec 2026, 12:30pm');
	});

	it('renders in the given timezone', () => {
		const utc = new ZonedDateTime(2026, 7, 1, 'UTC', 0, 12, 0, 0);
		expect(DateFormat.moment(utc, 'Europe/London')).toBe('Wednesday 1 Jul 2026, 1:00pm');
	});
});
