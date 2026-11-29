import type { Objective } from './story';
import type { MapStyle } from '../sim/mapgen';

export interface ScenarioDef {
  id: string;
  name: string;
  style: MapStyle;
  seed: number;
  blurb: string;
  money: number;
  loan: number;
  maxLoan: number;
  startLevel: number;
  months: number;
  objectives: Objective[];
  rainBias?: number;
  ownedFraction?: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  landPrice?: number;
}

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'meadow',
    name: 'Meadowbrook Fields',
    style: 'meadow',
    seed: 4021,
    blurb: 'Rolling green meadows and a sleepy village nearby. A gentle start.',
    money: 25000,
    loan: 10000,
    maxLoan: 40000,
    startLevel: 6,
    months: 10,
    objectives: [
      { type: 'guests', target: 250, label: 'Have 250 guests in the park' },
      { type: 'rating', target: 550, label: 'Park rating of 550+' },
    ],
    difficulty: 'Easy',
  },
  {
    id: 'lake',
    name: 'Lakeside Hollow',
    style: 'lake',
    seed: 7310,
    blurb: 'A glittering lake fills the middle of the park. Bridges and boardwalks are your friends.',
    money: 30000,
    loan: 15000,
    maxLoan: 60000,
    startLevel: 9,
    months: 12,
    objectives: [
      { type: 'park_value', target: 120000, label: 'Park value of $120,000' },
      { type: 'guests', target: 400, label: 'Have 400 guests in the park' },
    ],
    difficulty: 'Medium',
  },
  {
    id: 'canyon',
    name: 'Canyon Ridge',
    style: 'canyon',
    seed: 1993,
    blurb: 'A river carved this canyon over ten thousand years. Make the cliffs part of the thrill.',
    money: 40000,
    loan: 20000,
    maxLoan: 80000,
    startLevel: 14,
    months: 14,
    objectives: [
      { type: 'coaster_excitement', target: 7, label: 'A coaster with excitement 7.0+' },
      { type: 'guests', target: 500, label: 'Have 500 guests in the park' },
    ],
    difficulty: 'Hard',
  },
  {
    id: 'forest',
    name: 'Rainy Pines',
    style: 'forest',
    seed: 5150,
    blurb: 'A misty forest where it rains more often than not. Keep guests dry and happy.',
    money: 22000,
    loan: 10000,
    maxLoan: 50000,
    startLevel: 8,
    months: 12,
    rainBias: 0.6,
    objectives: [
      { type: 'happiness', target: 75, label: 'Average guest happiness of 75%+' },
      { type: 'guests', target: 300, label: 'Have 300 guests in the park' },
      { type: 'loan', target: 0, label: 'Repay the loan' },
    ],
    difficulty: 'Medium',
  },
  {
    id: 'island',
    name: 'Coral Cove Island',
    style: 'island',
    seed: 8888,
    blurb: 'A tiny tropical island with very little room to build. Every tile counts.',
    money: 35000,
    loan: 20000,
    maxLoan: 60000,
    startLevel: 12,
    months: 12,
    ownedFraction: 0.55,
    landPrice: 400,
    objectives: [
      { type: 'month_income', target: 25000, label: 'Earn $25,000 in one month' },
      { type: 'stars', target: 4, label: 'Earn a 4-star rating' },
    ],
    difficulty: 'Hard',
  },
];
