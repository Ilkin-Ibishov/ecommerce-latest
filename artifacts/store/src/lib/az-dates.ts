// Chrome ships no Azerbaijani dates: Intl prints "M12 24, Thu" for az-AZ there. Node and Firefox have them, so a test
// that only runs in Node does not show the fault. Azerbaijani names are written out here instead.

export const AZ_MONTHS = [
  "yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr",
] as const;

/** Sunday first, as in Date.getDay(). */
export const AZ_WEEKDAYS = [
  "bazar", "bazar ertəsi", "çərşənbə axşamı", "çərşənbə", "cümə axşamı", "cümə", "şənbə",
] as const;
