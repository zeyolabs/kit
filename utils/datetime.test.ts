import { CalendarDate } from '@internationalized/date';
import { describe, expect, it } from 'vitest';

import { Datetime } from './datetime';

describe('getDayOfDate', () => {
	it('returns the correct day of the week (0 = Monday)', () => {
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 5, 1))).toBe('Monday');
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 5, 2))).toBe('Tuesday');
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 5, 3))).toBe('Wednesday');
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 5, 4))).toBe('Thursday');
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 5, 5))).toBe('Friday');
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 5, 6))).toBe('Saturday');
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 5, 7))).toBe('Sunday');
	});

	it('handles dates across different months and years', () => {
		expect(Datetime.getDayOfDate(new CalendarDate(2023, 12, 25))).toBe('Monday');
		expect(Datetime.getDayOfDate(new CalendarDate(2024, 1, 1))).toBe('Monday');
		expect(Datetime.getDayOfDate(new CalendarDate(2024, 2, 29))).toBe('Thursday');
	});
});

describe('clampSpanStart', () => {
	it('returns the start unchanged when the span is within the limit', () => {
		const from = new CalendarDate(2026, 6, 1);
		const to = new CalendarDate(2026, 8, 27);
		expect(Datetime.clampSpanStart(from, to, 366)).toBe(from);
	});

	it('returns the start unchanged when the span equals the limit exactly', () => {
		const to = new CalendarDate(2026, 8, 27);
		const from = to.subtract({ days: 366 });
		expect(Datetime.clampSpanStart(from, to, 366)).toBe(from);
	});

	it('pulls the start forward when the span exceeds the limit', () => {
		const from = new CalendarDate(2024, 1, 1);
		const to = new CalendarDate(2026, 8, 27);
		const clamped = Datetime.clampSpanStart(from, to, 366);
		expect(to.compare(clamped)).toBe(366);
		expect(clamped.toString()).toBe('2025-08-26');
	});
});
