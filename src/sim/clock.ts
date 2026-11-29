/**
 * Game clock. One in-game day = DAY_SECONDS real seconds at 1x. Months have DAYS_PER_MONTH days.
 */
export const DAY_SECONDS = 480;
export const DAYS_PER_MONTH = 3;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));

export class Clock {
  /** total elapsed game seconds since park opened */
  t = 0;
  /** starting month (0 = Jan). Parks open in March by default */
  startMonth = 2;
  /** starting hour */
  startHour = 9;
  speed = 1;
  paused = false;

  get totalDays(): number {
    return this.t / DAY_SECONDS + this.startHour / 24;
  }
  get dayIndex(): number {
    return Math.floor(this.totalDays);
  }
  get hour(): number {
    return (this.totalDays % 1) * 24;
  }
  get monthIndex(): number {
    return Math.floor(this.dayIndex / DAYS_PER_MONTH) + this.startMonth;
  }
  get month(): number {
    return this.monthIndex % 12;
  }
  get year(): number {
    return Math.floor(this.monthIndex / 12) + 1;
  }
  get dayOfMonth(): number {
    return (this.dayIndex % DAYS_PER_MONTH) + 1;
  }
  /** 0..1 position in the calendar year (for seasons / sun) */
  get yearFrac(): number {
    return ((this.monthIndex % 12) + (this.dayIndex % DAYS_PER_MONTH + this.hour / 24) / DAYS_PER_MONTH) / 12;
  }
  /** months elapsed since start */
  get monthsElapsed(): number {
    return this.monthIndex - this.startMonth;
  }
  dateString(): string {
    return `${MONTHS[this.month]} ${this.dayOfMonth}, Year ${this.year}`;
  }
  timeString(): string {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }
}
