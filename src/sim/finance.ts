/**
 * Money, loans and the monthly income/expense ledger.
 */
export const INCOME_CATS = ['admissions', 'rides', 'food', 'drinks', 'merchandise', 'facilities'] as const;
export const EXPENSE_CATS = ['construction', 'rideRunning', 'stock', 'wages', 'research', 'marketing', 'land', 'interest'] as const;
export type IncomeCat = (typeof INCOME_CATS)[number];
export type ExpenseCat = (typeof EXPENSE_CATS)[number];
export type LedgerCat = IncomeCat | ExpenseCat;

export const CAT_LABEL: Record<LedgerCat, string> = {
  admissions: 'Park admissions',
  rides: 'Ride tickets',
  food: 'Food sales',
  drinks: 'Drink sales',
  merchandise: 'Merchandise',
  facilities: 'Facilities',
  construction: 'Construction',
  rideRunning: 'Ride running costs',
  stock: 'Shop stock',
  wages: 'Staff wages',
  research: 'Research',
  marketing: 'Marketing',
  land: 'Land purchase',
  interest: 'Loan interest',
};

export interface MonthRecord {
  label: string;
  values: Record<LedgerCat, number>;
  guests: number;
  rating: number;
  cash: number;
  parkValue: number;
}

function emptyValues(): Record<LedgerCat, number> {
  const v = {} as Record<LedgerCat, number>;
  for (const c of INCOME_CATS) v[c] = 0;
  for (const c of EXPENSE_CATS) v[c] = 0;
  return v;
}

export class Finance {
  money = 20000;
  loan = 10000;
  maxLoan = 50000;
  interestRate = 0.08; // annual
  unlimited = false;
  current: Record<LedgerCat, number> = emptyValues();
  history: MonthRecord[] = [];
  /** rolling cash history samples for charts (per day) */
  cashSamples: number[] = [];
  lifetimeIncome = 0;

  canAfford(cost: number): boolean {
    return this.unlimited || this.money >= cost;
  }

  spend(cat: ExpenseCat, amount: number): boolean {
    if (amount <= 0) return true;
    if (!this.unlimited) this.money -= amount;
    this.current[cat] += amount;
    return true;
  }

  earn(cat: IncomeCat | 'refund', amount: number) {
    if (amount === 0) return;
    if (cat === 'refund') {
      if (!this.unlimited) this.money += amount;
      this.current.construction -= amount;
      return;
    }
    if (!this.unlimited) this.money += amount;
    this.current[cat] += amount;
    this.lifetimeIncome += amount;
  }

  /** reward money that doesn't appear in the ledger */
  grant(amount: number) {
    if (!this.unlimited) this.money += amount;
  }

  borrow(amount: number): number {
    const a = Math.max(0, Math.min(amount, this.maxLoan - this.loan));
    this.loan += a;
    this.money += a;
    return a;
  }

  repay(amount: number): number {
    const a = Math.max(0, Math.min(amount, this.loan, this.unlimited ? this.loan : Math.max(0, this.money)));
    this.loan -= a;
    this.money -= a;
    return a;
  }

  /** Charge monthly interest; close the month into history */
  closeMonth(label: string, guests: number, rating: number, parkValue: number) {
    const interest = Math.round((this.loan * this.interestRate) / 12);
    this.spend('interest', interest);
    this.history.push({ label, values: { ...this.current }, guests, rating, cash: this.money, parkValue });
    if (this.history.length > 60) this.history.shift();
    this.current = emptyValues();
  }

  static totalIncome(v: Record<LedgerCat, number>) {
    let s = 0;
    for (const c of INCOME_CATS) s += v[c];
    return s;
  }
  static totalExpense(v: Record<LedgerCat, number>) {
    let s = 0;
    for (const c of EXPENSE_CATS) s += v[c];
    return s;
  }
}
