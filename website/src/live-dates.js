import { effectiveDate, isoDate, longDate, season } from './dates.js';

const formats = { effective: longDate, iso: isoDate, season };

export const liveDate = (kind, today) => formats[kind](effectiveDate(today));
