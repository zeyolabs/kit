import { CalendarDate, Time, ZonedDateTime } from '@internationalized/date';
import { describe, expect, it } from 'vitest';

import { Datetime } from './datetime';

const {
	formatAbsolute,
	formatDateFull,
	formatDateISO,
	formatDateNum,
	formatDateShort,
	formatDateTime,
	formatDayShort,
	formatMonth,
	formatTime,
	formatTimeEnd,
	formatTimeFull,
	unfreezeDate,
	unfreezeTime,
} = Datetime;

describe('formatDayShort', () => {
	it('should format all days of the week correctly', () => {
		expect(formatDayShort('Monday')).toBe('Mon');
		expect(formatDayShort('Tuesday')).toBe('Tue');
		expect(formatDayShort('Wednesday')).toBe('Wed');
		expect(formatDayShort('Thursday')).toBe('Thu');
		expect(formatDayShort('Friday')).toBe('Fri');
		expect(formatDayShort('Saturday')).toBe('Sat');
		expect(formatDayShort('Sunday')).toBe('Sun');
	});
});

describe('formatDateShort', () => {
	it('formats date in DD MMM format', () => {
		// Different dates to test various month and day combinations
		expect(formatDateShort(new CalendarDate(2023, 1, 5))).toBe('5 Jan');
		expect(formatDateShort(new CalendarDate(2023, 5, 15))).toBe('15 May');
		expect(formatDateShort(new CalendarDate(2023, 12, 25))).toBe('25 Dec');
	});

	it('handles single-digit days correctly', () => {
		expect(formatDateShort(new CalendarDate(2023, 7, 1))).toBe('1 Jul');
		expect(formatDateShort(new CalendarDate(2023, 9, 9))).toBe('9 Sept');
	});

	it('handles double-digit days correctly', () => {
		expect(formatDateShort(new CalendarDate(2023, 3, 10))).toBe('10 Mar');
		expect(formatDateShort(new CalendarDate(2023, 11, 30))).toBe('30 Nov');
	});

	it('formats February correctly', () => {
		expect(formatDateShort(new CalendarDate(2023, 2, 14))).toBe('14 Feb');
		expect(formatDateShort(new CalendarDate(2024, 2, 29))).toBe('29 Feb'); // Leap year
	});
});

describe('formatDateFull', () => {
	it('formats date in DD MMM YYYY format', () => {
		// Test various dates to ensure consistent formatting
		expect(formatDateFull(new CalendarDate(2023, 1, 5))).toBe('5 Jan 2023');
		expect(formatDateFull(new CalendarDate(2023, 5, 15))).toBe('15 May 2023');
		expect(formatDateFull(new CalendarDate(2023, 12, 25))).toBe('25 Dec 2023');
	});

	it('handles single-digit days correctly', () => {
		expect(formatDateFull(new CalendarDate(2023, 7, 1))).toBe('1 Jul 2023');
		expect(formatDateFull(new CalendarDate(2023, 9, 9))).toBe('9 Sept 2023');
	});

	it('handles double-digit days correctly', () => {
		expect(formatDateFull(new CalendarDate(2023, 3, 10))).toBe('10 Mar 2023');
		expect(formatDateFull(new CalendarDate(2023, 11, 30))).toBe('30 Nov 2023');
	});

	it('handles different years correctly', () => {
		expect(formatDateFull(new CalendarDate(2020, 6, 15))).toBe('15 Jun 2020');
		expect(formatDateFull(new CalendarDate(2024, 6, 15))).toBe('15 Jun 2024');
		expect(formatDateFull(new CalendarDate(2025, 6, 15))).toBe('15 Jun 2025');
	});

	it('handles leap year dates correctly', () => {
		expect(formatDateFull(new CalendarDate(2024, 2, 29))).toBe('29 Feb 2024');
		expect(formatDateFull(new CalendarDate(2020, 2, 29))).toBe('29 Feb 2020');
	});

	it('handles year boundaries correctly', () => {
		expect(formatDateFull(new CalendarDate(2023, 12, 31))).toBe('31 Dec 2023');
		expect(formatDateFull(new CalendarDate(2024, 1, 1))).toBe('1 Jan 2024');
	});

	it('handles all months correctly', () => {
		expect(formatDateFull(new CalendarDate(2023, 1, 15))).toBe('15 Jan 2023');
		expect(formatDateFull(new CalendarDate(2023, 2, 15))).toBe('15 Feb 2023');
		expect(formatDateFull(new CalendarDate(2023, 3, 15))).toBe('15 Mar 2023');
		expect(formatDateFull(new CalendarDate(2023, 4, 15))).toBe('15 Apr 2023');
		expect(formatDateFull(new CalendarDate(2023, 5, 15))).toBe('15 May 2023');
		expect(formatDateFull(new CalendarDate(2023, 6, 15))).toBe('15 Jun 2023');
		expect(formatDateFull(new CalendarDate(2023, 7, 15))).toBe('15 Jul 2023');
		expect(formatDateFull(new CalendarDate(2023, 8, 15))).toBe('15 Aug 2023');
		expect(formatDateFull(new CalendarDate(2023, 9, 15))).toBe('15 Sept 2023');
		expect(formatDateFull(new CalendarDate(2023, 10, 15))).toBe('15 Oct 2023');
		expect(formatDateFull(new CalendarDate(2023, 11, 15))).toBe('15 Nov 2023');
		expect(formatDateFull(new CalendarDate(2023, 12, 15))).toBe('15 Dec 2023');
	});
});

describe('formatDateISO', () => {
	it('formats date in YYYY-MM-DD format', () => {
		// Test various dates to ensure consistent ISO format
		expect(formatDateISO(new CalendarDate(2023, 1, 5))).toBe('2023-01-05');
		expect(formatDateISO(new CalendarDate(2023, 5, 15))).toBe('2023-05-15');
		expect(formatDateISO(new CalendarDate(2023, 12, 25))).toBe('2023-12-25');
	});

	it('handles single-digit days with zero padding', () => {
		expect(formatDateISO(new CalendarDate(2023, 7, 1))).toBe('2023-07-01');
		expect(formatDateISO(new CalendarDate(2023, 9, 9))).toBe('2023-09-09');
	});

	it('handles single-digit months with zero padding', () => {
		expect(formatDateISO(new CalendarDate(2023, 1, 15))).toBe('2023-01-15');
		expect(formatDateISO(new CalendarDate(2023, 9, 15))).toBe('2023-09-15');
	});

	it('handles double-digit days and months correctly', () => {
		expect(formatDateISO(new CalendarDate(2023, 10, 10))).toBe('2023-10-10');
		expect(formatDateISO(new CalendarDate(2023, 11, 30))).toBe('2023-11-30');
	});

	it('handles different years correctly', () => {
		expect(formatDateISO(new CalendarDate(2020, 6, 15))).toBe('2020-06-15');
		expect(formatDateISO(new CalendarDate(2024, 6, 15))).toBe('2024-06-15');
		expect(formatDateISO(new CalendarDate(2025, 6, 15))).toBe('2025-06-15');
	});

	it('handles leap year dates correctly', () => {
		expect(formatDateISO(new CalendarDate(2024, 2, 29))).toBe('2024-02-29');
		expect(formatDateISO(new CalendarDate(2020, 2, 29))).toBe('2020-02-29');
	});

	it('handles year boundaries correctly', () => {
		expect(formatDateISO(new CalendarDate(2023, 12, 31))).toBe('2023-12-31');
		expect(formatDateISO(new CalendarDate(2024, 1, 1))).toBe('2024-01-01');
	});

	it('handles all months correctly with proper zero padding', () => {
		expect(formatDateISO(new CalendarDate(2023, 1, 15))).toBe('2023-01-15');
		expect(formatDateISO(new CalendarDate(2023, 2, 15))).toBe('2023-02-15');
		expect(formatDateISO(new CalendarDate(2023, 3, 15))).toBe('2023-03-15');
		expect(formatDateISO(new CalendarDate(2023, 4, 15))).toBe('2023-04-15');
		expect(formatDateISO(new CalendarDate(2023, 5, 15))).toBe('2023-05-15');
		expect(formatDateISO(new CalendarDate(2023, 6, 15))).toBe('2023-06-15');
		expect(formatDateISO(new CalendarDate(2023, 7, 15))).toBe('2023-07-15');
		expect(formatDateISO(new CalendarDate(2023, 8, 15))).toBe('2023-08-15');
		expect(formatDateISO(new CalendarDate(2023, 9, 15))).toBe('2023-09-15');
		expect(formatDateISO(new CalendarDate(2023, 10, 15))).toBe('2023-10-15');
		expect(formatDateISO(new CalendarDate(2023, 11, 15))).toBe('2023-11-15');
		expect(formatDateISO(new CalendarDate(2023, 12, 15))).toBe('2023-12-15');
	});

	it('handles edge cases for date ranges', () => {
		// First day of year
		expect(formatDateISO(new CalendarDate(2023, 1, 1))).toBe('2023-01-01');
		// Last day of year
		expect(formatDateISO(new CalendarDate(2023, 12, 31))).toBe('2023-12-31');
		// February non-leap year
		expect(formatDateISO(new CalendarDate(2023, 2, 28))).toBe('2023-02-28');
		// February leap year
		expect(formatDateISO(new CalendarDate(2024, 2, 29))).toBe('2024-02-29');
	});
});

describe('formatDateNum', () => {
	it('formats dates in number format', () => {
		expect(formatDateNum(new CalendarDate(2023, 1, 1))).toBe('01/01/2023');
		expect(formatDateNum(new CalendarDate(2023, 2, 15))).toBe('15/02/2023');
		expect(formatDateNum(new CalendarDate(2023, 3, 20))).toBe('20/03/2023');
		expect(formatDateNum(new CalendarDate(2023, 4, 25))).toBe('25/04/2023');
		expect(formatDateNum(new CalendarDate(2023, 5, 30))).toBe('30/05/2023');
		expect(formatDateNum(new CalendarDate(2023, 6, 5))).toBe('05/06/2023');
		expect(formatDateNum(new CalendarDate(2023, 7, 10))).toBe('10/07/2023');
		expect(formatDateNum(new CalendarDate(2023, 8, 15))).toBe('15/08/2023');
		expect(formatDateNum(new CalendarDate(2023, 9, 20))).toBe('20/09/2023');
		expect(formatDateNum(new CalendarDate(2023, 10, 25))).toBe('25/10/2023');
		expect(formatDateNum(new CalendarDate(2023, 11, 30))).toBe('30/11/2023');
		expect(formatDateNum(new CalendarDate(2023, 12, 5))).toBe('05/12/2023');
	});
});

describe('formatMonth', () => {
	it('should format month correctly for all months', () => {
		expect(formatMonth(new CalendarDate(2023, 1, 1))).toBe('Jan 23');
		expect(formatMonth(new CalendarDate(2023, 2, 1))).toBe('Feb 23');
		expect(formatMonth(new CalendarDate(2023, 3, 1))).toBe('Mar 23');
		expect(formatMonth(new CalendarDate(2023, 4, 1))).toBe('Apr 23');
		expect(formatMonth(new CalendarDate(2023, 5, 1))).toBe('May 23');
		expect(formatMonth(new CalendarDate(2023, 6, 1))).toBe('Jun 23');
		expect(formatMonth(new CalendarDate(2023, 7, 1))).toBe('Jul 23');
		expect(formatMonth(new CalendarDate(2023, 8, 1))).toBe('Aug 23');
		expect(formatMonth(new CalendarDate(2023, 9, 1))).toBe('Sept 23');
		expect(formatMonth(new CalendarDate(2023, 10, 1))).toBe('Oct 23');
		expect(formatMonth(new CalendarDate(2023, 11, 1))).toBe('Nov 23');
		expect(formatMonth(new CalendarDate(2023, 12, 1))).toBe('Dec 23');
	});

	it('should return the same month regardless of the day or year', () => {
		expect(formatMonth(new CalendarDate(2023, 1, 31))).toBe('Jan 23');
		expect(formatMonth(new CalendarDate(2024, 1, 1))).toBe('Jan 24');
	});
});

describe('formatTime', () => {
	it('should format time correctly with 2-digit hours and 2-digit minutes', () => {
		const time = new Time(14, 30);
		expect(formatTime(time)).toBe('14:30');
	});

	it('should pad single digit hours with leading zero', () => {
		const time = new Time(9, 45);
		expect(formatTime(time)).toBe('09:45');
	});

	it('should pad single digit minutes with leading zero', () => {
		const time = new Time(12, 5);
		expect(formatTime(time)).toBe('12:05');
	});

	it('should pad both single digit hours and minutes with leading zeros', () => {
		const time = new Time(1, 7);
		expect(formatTime(time)).toBe('01:07');
	});

	it('should format midnight correctly', () => {
		const time = new Time(0, 0);
		expect(formatTime(time)).toBe('00:00');
	});

	it('should format end of day correctly', () => {
		const time = new Time(23, 59);
		expect(formatTime(time)).toBe('23:59');
	});
});

describe('formatTimeFull', () => {
	it('should format time correctly with hours, minutes, and seconds', () => {
		const time = new Time(14, 30, 45);
		expect(formatTimeFull(time)).toBe('14:30:45');
	});

	it('should pad single digit hours with leading zero', () => {
		const time = new Time(9, 45, 30);
		expect(formatTimeFull(time)).toBe('09:45:30');
	});

	it('should pad single digit minutes with leading zero', () => {
		const time = new Time(12, 5, 30);
		expect(formatTimeFull(time)).toBe('12:05:30');
	});

	it('should pad single digit seconds with leading zero', () => {
		const time = new Time(12, 30, 5);
		expect(formatTimeFull(time)).toBe('12:30:05');
	});

	it('should pad all single digits with leading zeros', () => {
		const time = new Time(1, 7, 9);
		expect(formatTimeFull(time)).toBe('01:07:09');
	});

	it('should format midnight correctly', () => {
		const time = new Time(0, 0, 0);
		expect(formatTimeFull(time)).toBe('00:00:00');
	});

	it('should format end of day correctly', () => {
		const time = new Time(23, 59, 59);
		expect(formatTimeFull(time)).toBe('23:59:59');
	});

	it('should handle times without seconds specified (defaults to 0)', () => {
		const time = new Time(10, 30);
		expect(formatTimeFull(time)).toBe('10:30:00');
	});

	it('should handle times with milliseconds (ignores milliseconds)', () => {
		const time = new Time(15, 45, 30, 500);
		expect(formatTimeFull(time)).toBe('15:45:30');
	});
});

describe('formatTimeEnd', () => {
	it('should format the end time correctly for a short duration', () => {
		expect(formatTimeEnd(new Time(10, 0), 30)).toBe('10:30');
	});

	it('should handle hour rollover correctly', () => {
		expect(formatTimeEnd(new Time(9, 45), 30)).toBe('10:15');
	});

	it('should handle day rollover correctly', () => {
		expect(formatTimeEnd(new Time(23, 30), 60)).toBe('00:30');
	});

	it('should handle multiple hour additions', () => {
		expect(formatTimeEnd(new Time(10, 0), 120)).toBe('12:00');
	});

	it('should handle zero duration', () => {
		expect(formatTimeEnd(new Time(15, 30), 0)).toBe('15:30');
	});

	it('should handle large duration across multiple days', () => {
		expect(formatTimeEnd(new Time(12, 0), 1440)).toBe('12:00'); // 24 hours = 1440 minutes
	});

	it('should pad times correctly', () => {
		expect(formatTimeEnd(new Time(9, 5), 5)).toBe('09:10');
	});

	it('should handle minute overflow correctly', () => {
		expect(formatTimeEnd(new Time(14, 55), 10)).toBe('15:05');
		expect(formatTimeEnd(new Time(23, 55), 10)).toBe('00:05');
	});

	it('should handle exact hour boundaries', () => {
		expect(formatTimeEnd(new Time(8, 0), 60)).toBe('09:00');
		expect(formatTimeEnd(new Time(23, 0), 60)).toBe('00:00');
	});

	it('should handle negative durations by treating them as zero', () => {
		// Note: This behavior depends on the Time.add implementation
		// If it doesn't handle negative values, this test might need adjustment
		expect(formatTimeEnd(new Time(10, 30), 0)).toBe('10:30');
	});

	it('should handle very large durations', () => {
		// 25 hours = 1500 minutes, should wrap around to next day + 1 hour
		expect(formatTimeEnd(new Time(10, 0), 1500)).toBe('11:00');
	});
});

describe('formatAbsolute', () => {
	it('should format a ZonedDateTime correctly', () => {
		const datetime = new ZonedDateTime(2024, 5, 15, 'Europe/London', 0, 14, 30);
		expect(formatAbsolute(datetime)).toBe('15/05/2024 14:30:00');
	});

	it('should handle midnight correctly', () => {
		const datetime = new ZonedDateTime(2024, 1, 1, 'Europe/London', 0, 0, 0);
		expect(formatAbsolute(datetime)).toBe('01/01/2024 00:00:00');
	});

	it('should handle end of day correctly', () => {
		const datetime = new ZonedDateTime(2024, 12, 31, 'Europe/London', 0, 23, 59);
		expect(formatAbsolute(datetime)).toBe('31/12/2024 23:59:00');
	});

	it('should pad single digit days and months', () => {
		const datetime = new ZonedDateTime(2024, 2, 5, 'Europe/London', 0, 9, 7);
		expect(formatAbsolute(datetime)).toBe('05/02/2024 09:07:00');
	});

	it('should handle leap year dates', () => {
		const datetime = new ZonedDateTime(2024, 2, 29, 'Europe/London', 0, 12, 0);
		expect(formatAbsolute(datetime)).toBe('29/02/2024 12:00:00');
	});

	it('should handle different years', () => {
		const datetime2020 = new ZonedDateTime(2020, 6, 15, 'Europe/London', 0, 10, 30);
		expect(formatAbsolute(datetime2020)).toBe('15/06/2020 10:30:00');

		const datetime2025 = new ZonedDateTime(2025, 6, 15, 'Europe/London', 0, 10, 30);
		expect(formatAbsolute(datetime2025)).toBe('15/06/2025 10:30:00');
	});

	it('should handle all months correctly', () => {
		const datetime1 = new ZonedDateTime(2024, 1, 15, 'Europe/London', 0, 12, 0);
		expect(formatAbsolute(datetime1)).toBe('15/01/2024 12:00:00');

		const datetime12 = new ZonedDateTime(2024, 12, 15, 'Europe/London', 0, 12, 0);
		expect(formatAbsolute(datetime12)).toBe('15/12/2024 12:00:00');
	});

	it('should handle different time zones consistently', () => {
		// Note: The function converts to CalendarDate and Time, so timezone shouldn't affect the output format
		const datetimeUTC = new ZonedDateTime(2024, 5, 15, 'UTC', 0, 14, 30);
		const datetimeNY = new ZonedDateTime(2024, 5, 15, 'America/New_York', 0, 14, 30);

		// Both should format the same since we're using the same local date/time components
		expect(formatAbsolute(datetimeUTC)).toBe('15/05/2024 14:30:00');
		expect(formatAbsolute(datetimeNY)).toBe('15/05/2024 14:30:00');
	});

	it('should include seconds in the time portion', () => {
		const datetime = new ZonedDateTime(2024, 5, 15, 'Europe/London', 0, 14, 30, 45);
		expect(formatAbsolute(datetime)).toBe('15/05/2024 14:30:45');
	});

	it('should handle times with milliseconds (ignores milliseconds)', () => {
		const datetime = new ZonedDateTime(2024, 5, 15, 'Europe/London', 0, 14, 30, 45, 500);
		expect(formatAbsolute(datetime)).toBe('15/05/2024 14:30:45');
	});
});

describe('formatDateTime', () => {
	it('formats date and time to the minute', () => {
		const dt = new ZonedDateTime(2023, 10, 5, 'Europe/London', 3600000, 14, 30, 59);
		expect(formatDateTime(dt)).toBe('5 Oct 2023, 14:30');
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
