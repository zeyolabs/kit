import { CalendarDate, CalendarDateTime, Time } from '@internationalized/date';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DateFormat } from './date-format';
import { Datetime, LocalDateF } from './datetime';

const SERVER_TIME_ZONE = 'Europe/London';
const dt = new LocalDateF(SERVER_TIME_ZONE);
const {
	checkOverlap,
	dateDiffWeeks,
	datesWithin,
	getDayIndexOfDate,
	getLastDateOfDay,
	getLastDatesOfDay,
	getLastMonths,
	getNextDateOfDay,
	isDateDay,
} = Datetime;

describe('getDayIndex', () => {
	it('returns the correct day index (0 = Monday)', () => {
		// Test specific dates with known day indices
		expect(getDayIndexOfDate(new CalendarDate(2023, 5, 1))).toBe(0); // May 1, 2023 was a Monday
		expect(getDayIndexOfDate(new CalendarDate(2023, 5, 2))).toBe(1); // May 2, 2023 was a Tuesday
		expect(getDayIndexOfDate(new CalendarDate(2023, 5, 3))).toBe(2); // May 3, 2023 was a Wednesday
		expect(getDayIndexOfDate(new CalendarDate(2023, 5, 4))).toBe(3); // May 4, 2023 was a Thursday
		expect(getDayIndexOfDate(new CalendarDate(2023, 5, 5))).toBe(4); // May 5, 2023 was a Friday
		expect(getDayIndexOfDate(new CalendarDate(2023, 5, 6))).toBe(5); // May 6, 2023 was a Saturday
		expect(getDayIndexOfDate(new CalendarDate(2023, 5, 7))).toBe(6); // May 7, 2023 was a Sunday
	});
});

describe('isDateDay', () => {
	it('correctly identifies when a date matches a specific day of week', () => {
		// Using known dates for testing specific days
		expect(isDateDay(new CalendarDate(2023, 5, 1), 'Monday')).toBe(true);
		expect(isDateDay(new CalendarDate(2023, 5, 2), 'Tuesday')).toBe(true);
		expect(isDateDay(new CalendarDate(2023, 5, 3), 'Wednesday')).toBe(true);
		expect(isDateDay(new CalendarDate(2023, 5, 4), 'Thursday')).toBe(true);
		expect(isDateDay(new CalendarDate(2023, 5, 5), 'Friday')).toBe(true);
		expect(isDateDay(new CalendarDate(2023, 5, 6), 'Saturday')).toBe(true);
		expect(isDateDay(new CalendarDate(2023, 5, 7), 'Sunday')).toBe(true);
	});

	it('correctly identifies when a date does not match a specific day of week', () => {
		// May 1, 2023 was a Monday, check against all other days
		const testDate = new CalendarDate(2023, 5, 1);
		expect(isDateDay(testDate, 'Tuesday')).toBe(false);
		expect(isDateDay(testDate, 'Wednesday')).toBe(false);
		expect(isDateDay(testDate, 'Thursday')).toBe(false);
		expect(isDateDay(testDate, 'Friday')).toBe(false);
		expect(isDateDay(testDate, 'Saturday')).toBe(false);
		expect(isDateDay(testDate, 'Sunday')).toBe(false);
	});

	it('handles dates across year boundaries', () => {
		// December 31, 2023 was a Sunday
		expect(isDateDay(new CalendarDate(2023, 12, 31), 'Sunday')).toBe(true);
		// January 1, 2024 was a Monday
		expect(isDateDay(new CalendarDate(2024, 1, 1), 'Monday')).toBe(true);
	});

	it('handles leap year dates correctly', () => {
		// February 29, 2024 was a Thursday
		expect(isDateDay(new CalendarDate(2024, 2, 29), 'Thursday')).toBe(true);
		expect(isDateDay(new CalendarDate(2024, 2, 29), 'Friday')).toBe(false);
	});
});

describe('isDateToday', () => {
	beforeEach(() => {
		// Mock current date to 2024-05-15
		const currentDate = new CalendarDate(2024, 5, 15);
		vi.useFakeTimers();
		vi.setSystemTime(currentDate.toDate(SERVER_TIME_ZONE));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('returns true when date is today', () => {
		const today = new CalendarDate(2024, 5, 15);
		expect(dt.isDateToday(today)).toBe(true);
	});

	it('returns false when date is in the past', () => {
		const yesterday = new CalendarDate(2024, 5, 14);
		expect(dt.isDateToday(yesterday)).toBe(false);

		const lastMonth = new CalendarDate(2024, 4, 15);
		expect(dt.isDateToday(lastMonth)).toBe(false);

		const lastYear = new CalendarDate(2023, 5, 15);
		expect(dt.isDateToday(lastYear)).toBe(false);
	});

	it('returns false when date is in the future', () => {
		const tomorrow = new CalendarDate(2024, 5, 16);
		expect(dt.isDateToday(tomorrow)).toBe(false);

		const nextMonth = new CalendarDate(2024, 6, 15);
		expect(dt.isDateToday(nextMonth)).toBe(false);

		const nextYear = new CalendarDate(2025, 5, 15);
		expect(dt.isDateToday(nextYear)).toBe(false);
	});

	it('handles date comparison at day boundaries', () => {
		// Still the same day regardless of time of day
		vi.setSystemTime(new CalendarDateTime(2024, 5, 15, 0, 0, 1).toDate(SERVER_TIME_ZONE));
		expect(dt.isDateToday(new CalendarDate(2024, 5, 15))).toBe(true);

		vi.setSystemTime(new CalendarDateTime(2024, 5, 15, 23, 59, 59).toDate(SERVER_TIME_ZONE));
		expect(dt.isDateToday(new CalendarDate(2024, 5, 15))).toBe(true);
	});
});

describe('ageFromDob', () => {
	beforeEach(() => {
		// Mock current date to 2025-03-30
		const mockDate = new CalendarDate(2025, 3, 30);
		vi.useFakeTimers();
		vi.setSystemTime(mockDate.toDate(SERVER_TIME_ZONE));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('should calculate age correctly for a normal case', () => {
		const dob = new CalendarDate(2000, 3, 30);
		expect(dt.ageFromDob(dob)).toBe(25);
	});

	it('should calculate age correctly when birthday is today', () => {
		const dob = new CalendarDate(2000, 3, 30);
		expect(dt.ageFromDob(dob)).toBe(25);
	});

	it('should calculate age correctly for someone born yesterday', () => {
		const dob = new CalendarDate(2000, 3, 29);
		expect(dt.ageFromDob(dob)).toBe(25);
	});

	it('should calculate age correctly for someone born tomorrow', () => {
		const dob = new CalendarDate(2000, 3, 31);
		expect(dt.ageFromDob(dob)).toBe(24);
	});

	it('should handle leap year birthdays', () => {
		const dob = new CalendarDate(2000, 2, 29);
		expect(dt.ageFromDob(dob)).toBe(25);
	});

	it('should return -1 and log for future dates', () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const futureDob = new CalendarDate(2026, 1, 1);
		expect(dt.ageFromDob(futureDob)).toBe(-1);
		expect(spy).toHaveBeenCalled();
		spy.mockRestore();
	});

	it('should handle month boundary cases', () => {
		const dob = new CalendarDate(2000, 2, 28);
		expect(dt.ageFromDob(dob)).toBe(25);
	});

	it('should handle year boundary cases', () => {
		const dob = new CalendarDate(2000, 12, 31);
		expect(dt.ageFromDob(dob)).toBe(24);
	});
});

describe('getNextDateOfDay', () => {
	it('returns the next date within the week', () => {
		const date = new CalendarDate(2025, 8, 11); // Monday
		const nextTuesday = getNextDateOfDay('Tuesday', date);
		expect(DateFormat.dateISO(nextTuesday)).toBe('2025-08-12');
		const nextSunday = getNextDateOfDay('Sunday', date);
		expect(DateFormat.dateISO(nextSunday)).toBe('2025-08-17');
	});

	it('returns the next date crossing over', () => {
		const date = new CalendarDate(2025, 8, 14); // Thursday
		const nextMonday = getNextDateOfDay('Monday', date);
		expect(DateFormat.dateISO(nextMonday)).toBe('2025-08-18');
		const nextWednesday = getNextDateOfDay('Wednesday', date);
		expect(DateFormat.dateISO(nextWednesday)).toBe('2025-08-20');
	});
});

describe('getLastDateOfDay', () => {
	const startDate = new CalendarDate(2024, 4, 10);

	it('returns today when it matches the requested day', () => {
		// Wednesday is day 2
		expect(DateFormat.dateISO(getLastDateOfDay('Wednesday', startDate))).toBe('2024-04-10');
	});

	it('returns the most recent occurrence of the requested day', () => {
		// Most recent Monday (day 0) was 2 days ago
		expect(DateFormat.dateISO(getLastDateOfDay('Monday', startDate))).toBe('2024-04-08');
		// Most recent Tuesday (day 1) was 1 day ago
		expect(DateFormat.dateISO(getLastDateOfDay('Tuesday', startDate))).toBe('2024-04-09');
		// Most recent Thursday (day 3) was 6 days ago
		expect(DateFormat.dateISO(getLastDateOfDay('Thursday', startDate))).toBe('2024-04-04');
	});

	it('handles week boundaries correctly', () => {
		// Most recent Sunday (day 6) was 3 days ago
		expect(DateFormat.dateISO(getLastDateOfDay('Sunday', startDate))).toBe('2024-04-07');
	});
});

describe('getLastDatesOfDay', () => {
	const startDate = new CalendarDate(2024, 4, 10);

	it('returns the most recent date for a given day of the week', () => {
		// If today is Wednesday (day 2), the most recent Monday (day 0) was 2 days ago
		const mondayDates = getLastDatesOfDay('Monday', 1, startDate);
		expect(mondayDates).toHaveLength(1);
		expect(DateFormat.dateISO(mondayDates[0])).toBe('2024-04-08');

		// The most recent Tuesday (day 1) was 1 day ago
		const tuesdayDates = getLastDatesOfDay('Tuesday', 1, startDate);
		expect(tuesdayDates).toHaveLength(1);
		expect(DateFormat.dateISO(tuesdayDates[0])).toBe('2024-04-09');

		// The most recent Wednesday (day 2) is today
		const wednesdayDates = getLastDatesOfDay('Wednesday', 1, startDate);
		expect(wednesdayDates).toHaveLength(1);
		expect(DateFormat.dateISO(wednesdayDates[0])).toBe('2024-04-10');
	});

	it('returns multiple dates when count > 1', () => {
		// Get the last 3 Mondays (ordered from oldest to most recent)
		const mondayDates = getLastDatesOfDay('Monday', 3, startDate);
		expect(mondayDates).toHaveLength(3);
		expect(DateFormat.dateISO(mondayDates[0])).toBe('2024-03-25'); // Oldest Monday
		expect(DateFormat.dateISO(mondayDates[1])).toBe('2024-04-01'); // Middle Monday
		expect(DateFormat.dateISO(mondayDates[2])).toBe('2024-04-08'); // Most recent Monday
	});

	it('returns empty array when count is 0 or negative', () => {
		expect(getLastDatesOfDay('Monday', 0, startDate)).toEqual([]);
		expect(getLastDatesOfDay('Monday', -1, startDate)).toEqual([]);
	});

	it('handles week boundaries correctly when looking back', () => {
		// If today is Wednesday (day 2), the most recent Sunday (day 6) was 3 days ago
		const sundayDates = getLastDatesOfDay('Sunday', 2, startDate);
		expect(sundayDates).toHaveLength(2);
		expect(DateFormat.dateISO(sundayDates[0])).toBe('2024-03-31'); // Previous Sunday (oldest)
		expect(DateFormat.dateISO(sundayDates[1])).toBe('2024-04-07'); // Most recent Sunday
	});
});

describe('getLastMonths', () => {
	const startDate = new CalendarDate(2024, 5, 15);

	it('should return the correct first day of the last 3 months', () => {
		const months = getLastMonths(3, startDate);
		expect(months).toHaveLength(3);
		expect(DateFormat.dateISO(months[0])).toBe('2024-03-01');
		expect(DateFormat.dateISO(months[1])).toBe('2024-04-01');
		expect(DateFormat.dateISO(months[2])).toBe('2024-05-01');
	});

	it('should return the correct first day of the last month', () => {
		const months = getLastMonths(1, startDate);
		expect(months).toHaveLength(1);
		expect(DateFormat.dateISO(months[0])).toBe('2024-05-01');
	});

	it('should handle year boundaries correctly', () => {
		// Mock current date to 2024-02-15
		const startDate = new CalendarDate(2024, 2, 15);
		const months = getLastMonths(4, startDate);
		expect(months).toHaveLength(4);
		expect(DateFormat.dateISO(months[0])).toBe('2023-11-01');
		expect(DateFormat.dateISO(months[1])).toBe('2023-12-01');
		expect(DateFormat.dateISO(months[2])).toBe('2024-01-01');
		expect(DateFormat.dateISO(months[3])).toBe('2024-02-01');
	});

	it('should return an empty array when count is 0', () => {
		const months = getLastMonths(0, startDate);
		expect(months).toEqual([]);
	});

	it('should return an empty array when count is negative', () => {
		const months = getLastMonths(-2, startDate);
		expect(months).toEqual([]);
	});

	it('should handle the start of a month correctly', () => {
		const startDate = new CalendarDate(2023, 8, 1);
		const months = getLastMonths(3, startDate);
		expect(months).toHaveLength(3);
		expect(DateFormat.dateISO(months[0])).toBe('2023-06-01');
		expect(DateFormat.dateISO(months[1])).toBe('2023-07-01');
		expect(DateFormat.dateISO(months[2])).toBe('2023-08-01');
	});

	it('should handle the end of a month correctly', () => {
		// Mock current date to 2024-03-31
		const startDate = new CalendarDate(2024, 3, 31);
		const months = getLastMonths(2, startDate);
		expect(months).toHaveLength(2);
		expect(DateFormat.dateISO(months[0])).toBe('2024-02-01');
		expect(DateFormat.dateISO(months[1])).toBe('2024-03-01');
	});
});

describe('checkOverlap', () => {
	// Helper Times
	const t0900 = new Time(9, 0);
	const t1000 = new Time(10, 0);
	const t1100 = new Time(11, 0);
	const t1200 = new Time(12, 0);
	const t0000 = new Time(0, 0);
	const t2359 = new Time(23, 59);

	// 1. No Overlap
	it('should return false when Range 1 is strictly before Range 2', () => {
		// R1: 09:00 - 10:00, R2: 11:00 - 12:00
		expect(checkOverlap(t0900, t1000, t1100, t1200)).toBe(false);
	});

	it('should return false when Range 1 is strictly after Range 2', () => {
		// R1: 11:00 - 12:00, R2: 09:00 - 10:00
		expect(checkOverlap(t1100, t1200, t0900, t1000)).toBe(false);
	});

	// 2. Partial Overlap
	it('should return true when Range 1 starts before and ends within Range 2', () => {
		// R1: 09:00 - 11:00, R2: 10:00 - 12:00
		expect(checkOverlap(t0900, t1100, t1000, t1200)).toBe(true);
	});

	it('should return true when Range 2 starts before and ends within Range 1', () => {
		// R1: 10:00 - 12:00, R2: 09:00 - 11:00
		expect(checkOverlap(t1000, t1200, t0900, t1100)).toBe(true);
	});

	// 3. Complete Overlap
	it('should return true when Range 2 is fully contained within Range 1 (subset)', () => {
		// R1: 09:00 - 12:00, R2: 10:00 - 11:00
		expect(checkOverlap(t0900, t1200, t1000, t1100)).toBe(true);
	});

	it('should return true when Range 1 is fully contained within Range 2 (superset)', () => {
		// R1: 10:00 - 11:00, R2: 09:00 - 12:00
		expect(checkOverlap(t1000, t1100, t0900, t1200)).toBe(true);
	});

	// 4. Boundary Conditions (Touching - not considered overlapping)
	it('should return false when end time of Range 1 equals start time of Range 2', () => {
		// R1: 09:00 - 10:00, R2: 10:00 - 11:00
		expect(checkOverlap(t0900, t1000, t1000, t1100)).toBe(false);
	});

	it('should return false when start time of Range 1 equals end time of Range 2', () => {
		// R1: 10:00 - 11:00, R2: 09:00 - 10:00
		expect(checkOverlap(t1000, t1100, t0900, t1000)).toBe(false);
	});

	// 5. Identical Ranges
	it('should return true when ranges are identical', () => {
		// R1: 10:00 - 11:00, R2: 10:00 - 11:00
		expect(checkOverlap(t1000, t1100, t1000, t1100)).toBe(true);
	});

	// 6. Edge Cases
	it('should handle overlap involving the earliest time (00:00)', () => {
		// R1: 00:00 - 09:00, R2: 08:00 - 10:00
		expect(checkOverlap(t0000, t0900, new Time(8, 0), t1000)).toBe(true);
		// R1: 00:00 - 01:00, R2: 01:00 - 02:00 (Boundary)
		expect(checkOverlap(t0000, new Time(1, 0), new Time(1, 0), new Time(2, 0))).toBe(false);
		// R1: 00:00 - 01:00, R2: 02:00 - 03:00 (No overlap)
		expect(checkOverlap(t0000, new Time(1, 0), new Time(2, 0), new Time(3, 0))).toBe(false);
	});

	it('should handle overlap involving the latest time (23:59)', () => {
		// R1: 22:00 - 23:59, R2: 23:00 - 23:59
		expect(checkOverlap(new Time(22, 0), t2359, new Time(23, 0), t2359)).toBe(true);
		// R1: 23:00 - 23:59, R2: 22:00 - 23:00 (Boundary)
		expect(checkOverlap(new Time(23, 0), t2359, new Time(22, 0), new Time(23, 0))).toBe(false);
		// R1: 23:00 - 23:59, R2: 21:00 - 22:00 (No overlap)
		expect(checkOverlap(new Time(23, 0), t2359, new Time(21, 0), new Time(22, 0))).toBe(false);
	});

	it('should handle zero-duration ranges', () => {
		// Zero-duration R1 touching start of R2
		// R1: 10:00 - 10:00, R2: 10:00 - 11:00
		expect(checkOverlap(t1000, t1000, t1000, t1100)).toBe(false);
		// Zero-duration R1 touching end of R2
		// R1: 11:00 - 11:00, R2: 10:00 - 11:00
		expect(checkOverlap(t1100, t1100, t1000, t1100)).toBe(false);
		// Zero-duration R1 inside R2
		// R1: 10:30 - 10:30, R2: 10:00 - 11:00
		const t1030 = new Time(10, 30);
		expect(checkOverlap(t1030, t1030, t1000, t1100)).toBe(true);
		// Zero-duration R1 outside R2
		// R1: 09:00 - 09:00, R2: 10:00 - 11:00
		expect(checkOverlap(t0900, t0900, t1000, t1100)).toBe(false);
		// Two zero-duration ranges at the same time
		// R1: 10:00 - 10:00, R2: 10:00 - 10:00
		expect(checkOverlap(t1000, t1000, t1000, t1000)).toBe(false);
		// Two zero-duration ranges at different times
		// R1: 09:00 - 09:00, R2: 10:00 - 10:00
		expect(checkOverlap(t0900, t0900, t1000, t1000)).toBe(false);
	});
});

describe('datesWithin', () => {
	it('should return true when dates are within the specified duration', () => {
		const date1 = new CalendarDate(2024, 5, 1);
		const date2 = new CalendarDate(2024, 5, 3);

		// 3 days duration should include the end date
		expect(datesWithin(date1, date2, { days: 3 })).toBe(true);
		expect(datesWithin(date1, date2, { days: 2 })).toBe(true);
	});

	it('should return false when dates are outside the specified duration', () => {
		const date1 = new CalendarDate(2024, 5, 1);
		const date2 = new CalendarDate(2024, 5, 5);

		// 3 days duration should not include date 4 days later
		expect(datesWithin(date1, date2, { days: 3 })).toBe(false);
		expect(datesWithin(date1, date2, { days: 1 })).toBe(false);
	});

	it('should handle same date as within duration', () => {
		const date = new CalendarDate(2024, 5, 1);
		expect(datesWithin(date, date, { days: 0 })).toBe(true);
		expect(datesWithin(date, date, { days: 1 })).toBe(true);
	});

	it('should return false when date1 is after date2', () => {
		const date1 = new CalendarDate(2024, 5, 5);
		const date2 = new CalendarDate(2024, 5, 1);

		expect(datesWithin(date1, date2, { days: 10 })).toBe(false);
	});

	it('should handle week-based durations', () => {
		const date1 = new CalendarDate(2024, 5, 1);
		const date2 = new CalendarDate(2024, 5, 8); // 7 days later

		expect(datesWithin(date1, date2, { weeks: 1 })).toBe(true);
		expect(datesWithin(date1, date2, { days: 7 })).toBe(true);

		const date3 = new CalendarDate(2024, 5, 15); // 14 days later
		expect(datesWithin(date1, date3, { weeks: 2 })).toBe(true);
		expect(datesWithin(date1, date3, { weeks: 1 })).toBe(false);
	});

	it('should handle month-based durations', () => {
		const date1 = new CalendarDate(2024, 5, 1);
		const date2 = new CalendarDate(2024, 6, 1); // 1 month later

		expect(datesWithin(date1, date2, { months: 1 })).toBe(true);
		expect(datesWithin(date1, date2, { days: 30 })).toBe(false); // May has 31 days

		const date3 = new CalendarDate(2024, 7, 1); // 2 months later
		expect(datesWithin(date1, date3, { months: 2 })).toBe(true);
		expect(datesWithin(date1, date3, { months: 1 })).toBe(false);
	});

	it('should handle year-based durations', () => {
		const date1 = new CalendarDate(2024, 5, 1);
		const date2 = new CalendarDate(2025, 5, 1); // 1 year later

		expect(datesWithin(date1, date2, { years: 1 })).toBe(true);
		expect(datesWithin(date1, date2, { months: 12 })).toBe(true);

		const date3 = new CalendarDate(2026, 5, 1); // 2 years later
		expect(datesWithin(date1, date3, { years: 2 })).toBe(true);
		expect(datesWithin(date1, date3, { years: 1 })).toBe(false);
	});

	it('should handle boundary conditions', () => {
		const date1 = new CalendarDate(2024, 5, 1);
		const date2 = new CalendarDate(2024, 5, 2); // exactly 1 day later

		expect(datesWithin(date1, date2, { days: 1 })).toBe(true);

		const date3 = new CalendarDate(2024, 5, 1);
		const date4 = new CalendarDate(2024, 5, 1); // same day
		expect(datesWithin(date3, date4, { days: 0 })).toBe(true);
	});
});

describe('dateDiffWeeks', () => {
	it('should calculate the difference in weeks between two dates', () => {
		const date1 = new CalendarDate(2024, 5, 1);
		const date2 = new CalendarDate(2024, 5, 15);
		expect(dateDiffWeeks(date1, date2)).toBe(2);

		const date3 = new CalendarDate(2024, 5, 1);
		const date4 = new CalendarDate(2024, 5, 8);
		expect(dateDiffWeeks(date3, date4)).toBe(1);

		const date5 = new CalendarDate(2024, 5, 1);
		const date6 = new CalendarDate(2024, 5, 7);
		expect(dateDiffWeeks(date5, date6)).toBe(0);

		const date7 = new CalendarDate(2024, 5, 1);
		const date8 = new CalendarDate(2024, 5, 6);
		expect(dateDiffWeeks(date7, date8)).toBe(0);

		const date9 = new CalendarDate(2024, 5, 1);
		const date10 = new CalendarDate(2024, 5, 2);
		expect(dateDiffWeeks(date9, date10)).toBe(0);
	});
});

describe('dateWithin', () => {
	beforeEach(() => {
		// Mock current date to 2024-05-15
		const mockDate = new CalendarDate(2024, 5, 15);
		vi.useFakeTimers();
		vi.setSystemTime(mockDate.toDate(SERVER_TIME_ZONE));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('returns true when date is today with zero duration', () => {
		const today = new CalendarDate(2024, 5, 15);
		expect(dt.dateWithin(today, { days: 0 })).toBe(true);
	});

	it('returns true when date is within the duration (days)', () => {
		const twoDaysAgo = new CalendarDate(2024, 5, 13);
		expect(dt.dateWithin(twoDaysAgo, { days: 2 })).toBe(true);
		expect(dt.dateWithin(twoDaysAgo, { days: 3 })).toBe(true);
	});

	it('returns false when date is outside the duration (days)', () => {
		const threeDaysAgo = new CalendarDate(2024, 5, 12);
		expect(dt.dateWithin(threeDaysAgo, { days: 2 })).toBe(false);
	});

	it('returns false when date is in the future', () => {
		const tomorrow = new CalendarDate(2024, 5, 16);
		expect(dt.dateWithin(tomorrow, { days: 5 })).toBe(false);
	});

	it('returns true at the exact boundary', () => {
		const exactBoundary = new CalendarDate(2024, 5, 8);
		expect(dt.dateWithin(exactBoundary, { weeks: 1 })).toBe(true);
	});

	it('returns false just past the boundary', () => {
		const pastBoundary = new CalendarDate(2024, 5, 7);
		expect(dt.dateWithin(pastBoundary, { weeks: 1 })).toBe(false);
	});

	it('works with week durations', () => {
		const twoWeeksAgo = new CalendarDate(2024, 5, 1);
		expect(dt.dateWithin(twoWeeksAgo, { weeks: 2 })).toBe(true);
		expect(dt.dateWithin(twoWeeksAgo, { weeks: 1 })).toBe(false);
	});

	it('works with month durations', () => {
		const lastMonth = new CalendarDate(2024, 4, 15);
		expect(dt.dateWithin(lastMonth, { months: 1 })).toBe(true);
		expect(dt.dateWithin(lastMonth, { months: 0 })).toBe(false);
	});

	it('works with year durations', () => {
		const lastYear = new CalendarDate(2023, 5, 15);
		expect(dt.dateWithin(lastYear, { years: 1 })).toBe(true);
		expect(dt.dateWithin(lastYear, { months: 11 })).toBe(false);
	});
});
