/**
 * Story campaign, quests, daily tasks and achievements.
 */
export type CharId = 'rosa' | 'mabel' | 'theo' | 'victor' | 'mayor';
export type Mood = 'happy' | 'neutral' | 'sad' | 'angry' | 'smug' | 'surprised';

export interface Character {
  id: CharId;
  name: string;
  role: string;
  color: string;
  portrait: {
    skin: string;
    hair: string;
    hairStyle: 'bun' | 'curly' | 'slick' | 'short' | 'long' | 'bob';
    eyes: string;
    shirt: string;
    accessory?: 'glasses' | 'hardhat' | 'tie' | 'pearls' | 'scarf' | 'sash';
    beard?: boolean;
    age?: 'old' | 'young' | 'mid';
  };
}

export const CHARACTERS: Record<CharId, Character> = {
  rosa: { id: 'rosa', name: 'Grandma Rosa', role: 'Park founder', color: '#e8739a', portrait: { skin: '#f2c9a8', hair: '#e6e6ea', hairStyle: 'bun', eyes: '#5a3b2a', shirt: '#c94f7c', accessory: 'pearls', age: 'old' } },
  mabel: { id: 'mabel', name: 'Mabel Fairweather', role: 'Head Engineer', color: '#f2a33a', portrait: { skin: '#e3b088', hair: '#9a8f86', hairStyle: 'bob', eyes: '#3c5a7a', shirt: '#2f6ea8', accessory: 'hardhat', age: 'old' } },
  theo: { id: 'theo', name: 'Theo Lindqvist', role: 'Marketing Whiz', color: '#4fb3e8', portrait: { skin: '#c98a5c', hair: '#2b1d16', hairStyle: 'curly', eyes: '#2a1a10', shirt: '#f2c94c', accessory: 'glasses', age: 'young' } },
  victor: { id: 'victor', name: 'Victor Graves', role: 'CEO, MegaMax Leisure', color: '#8a5cf2', portrait: { skin: '#f0cfb4', hair: '#1c1c22', hairStyle: 'slick', eyes: '#4a4a52', shirt: '#2a2a36', accessory: 'tie', age: 'mid' } },
  mayor: { id: 'mayor', name: 'Mayor Ines Okafor', role: 'Mayor of Bramblewood', color: '#3fbf7f', portrait: { skin: '#8a5636', hair: '#1e140e', hairStyle: 'long', eyes: '#2a1a10', shirt: '#1f7a55', accessory: 'sash', age: 'mid' } },
};

export interface DialogLine {
  who: CharId;
  text: string;
  mood?: Mood;
}

export type ObjectiveType =
  | 'path' | 'build' | 'build_kind' | 'open_rides' | 'guests' | 'total_guests' | 'rating' | 'stars' | 'cash'
  | 'month_income' | 'staff' | 'coaster_built' | 'coaster_excitement' | 'coaster_inversion' | 'happiness' | 'sell'
  | 'riders' | 'land' | 'lamps' | 'night_guests' | 'loan' | 'park_value' | 'clean' | 'scenery' | 'trees'
  | 'marketing' | 'level' | 'swept' | 'rides_total';

export interface Objective {
  type: ObjectiveType;
  target: number;
  param?: string;
  label: string;
}

export interface Rewards {
  cash?: number;
  xp?: number;
  tickets?: number;
}

export interface QuestDef {
  id: string;
  chapter?: number;
  title: string;
  giver: CharId;
  intro: DialogLine[];
  outro?: DialogLine[];
  objectives: Objective[];
  rewards: Rewards;
  hint?: string;
  /** build menu tab to highlight */
  focus?: string;
}

export interface Chapter {
  n: number;
  title: string;
  blurb: string;
}

export const CHAPTERS: Chapter[] = [
  { n: 1, title: 'A Faded Dream', blurb: 'Bramblewood Park is yours. It just needs a little love.' },
  { n: 2, title: 'Open for Business', blurb: 'Word is spreading. Time to give guests a reason to stay.' },
  { n: 3, title: 'First Thrills', blurb: 'A rival appears, and Bramblewood needs a roller coaster.' },
  { n: 4, title: 'Lights and Laughter', blurb: 'The Mayor wants to hold the Lantern Festival in your park.' },
  { n: 5, title: 'Growing Pains', blurb: 'The crowds are growing. So must the park.' },
  { n: 6, title: 'The Rival\'s Gambit', blurb: 'MegaMax World is opening. Bramblewood must shine brighter.' },
  { n: 7, title: 'Crown Jewel', blurb: 'Build the coaster Grandma Rosa always dreamed of.' },
];

export const PROLOGUE: DialogLine[] = [
  { who: 'rosa', text: 'My dearest grandchild, if you are reading this, Bramblewood Park is yours now.', mood: 'happy' },
  { who: 'rosa', text: 'It hasn\'t been the same since the old coaster closed, but I know you can make it sparkle again. Make people smile. That\'s all a park ever needs to do.', mood: 'neutral' },
  { who: 'mabel', text: 'So you\'re Rosa\'s grandkid! I\'m Mabel. I kept the lights on here for thirty years. Well... mostly on.', mood: 'happy' },
  { who: 'mabel', text: 'The front gates are still standing, but that\'s about all. Roll up your sleeves, boss. Let\'s get to work!', mood: 'happy' },
];

const q = (d: QuestDef) => d;

export const STORY: QuestDef[] = [
  // ---- chapter 1
  q({ id: 'c1_paths', chapter: 1, title: 'Paving the Way', giver: 'mabel', focus: 'paths',
    intro: [{ who: 'mabel', text: 'Guests need somewhere to walk. Lay footpaths leading from the entrance plaza into the park. Click and drag to build a whole line at once.' }],
    objectives: [{ type: 'path', target: 12, label: 'Build 12 path tiles' }],
    rewards: { cash: 500, xp: 80 },
    hint: 'Open Paths in the build bar, choose a surface, then drag on the ground.' }),
  q({ id: 'c1_carousel', chapter: 1, title: 'The Heart of the Park', giver: 'mabel', focus: 'gentle',
    intro: [{ who: 'mabel', text: 'Every park needs a heart. Rosa loved the carousel. Let\'s build a brand-new Grand Carousel and open it to the public!' },
      { who: 'mabel', text: 'Make sure its entrance and exit gates touch a path, or guests won\'t be able to reach it.', mood: 'neutral' }],
    objectives: [{ type: 'build', param: 'carousel', target: 1, label: 'Build a Grand Carousel' }, { type: 'open_rides', target: 1, label: 'Open a ride' }],
    outro: [{ who: 'mabel', text: 'Listen to that music! Just like old times.', mood: 'happy' }],
    rewards: { cash: 1000, xp: 150, tickets: 2 },
    hint: 'Click a ride to open its window, then press Open.' }),
  q({ id: 'c1_food', chapter: 1, title: 'Fed and Watered', giver: 'mabel', focus: 'shops',
    intro: [{ who: 'mabel', text: 'Happy guests are well-fed guests! Build a Burger Grill and a Soda Fountain facing a path.' }],
    objectives: [{ type: 'build', param: 'burger', target: 1, label: 'Build a Burger Grill' }, { type: 'build', param: 'drinks', target: 1, label: 'Build a Soda Fountain' }],
    rewards: { cash: 600, xp: 100 } }),
  q({ id: 'c1_restroom', chapter: 1, title: 'The Necessities', giver: 'mabel', focus: 'facilities',
    intro: [{ who: 'mabel', text: 'And now... ahem... the necessities. Restrooms. Trust me on this one.' }, { who: 'mabel', text: 'Hire a handyman too. Guests drop litter, and somebody has to sweep it up.' }],
    objectives: [{ type: 'build', param: 'restroom', target: 1, label: 'Build Restrooms' }, { type: 'staff', param: 'handyman', target: 1, label: 'Hire a handyman' }],
    rewards: { cash: 600, xp: 100 } }),
  q({ id: 'c1_opening', chapter: 1, title: 'Opening Day', giver: 'theo',
    intro: [{ who: 'theo', text: 'Hi hi hi! Theo Lindqvist. Marketing, social media, balloon animals. Mabel says you\'re the new boss!', mood: 'happy' },
      { who: 'theo', text: 'Let\'s get some people through those gates. Get 40 guests into the park at once!' }],
    objectives: [{ type: 'guests', target: 40, label: 'Have 40 guests in the park' }],
    outro: [{ who: 'theo', text: 'Forty happy faces! I\'m posting this everywhere.', mood: 'happy' }],
    rewards: { cash: 1500, xp: 250, tickets: 3 } }),
  // ---- chapter 2
  q({ id: 'c2_variety', chapter: 2, title: 'Something for Everyone', giver: 'mabel', focus: 'gentle',
    intro: [{ who: 'mabel', text: 'Guests get bored riding the same thing over and over. Let\'s have at least three rides in the park.' }],
    objectives: [{ type: 'rides_total', target: 3, label: 'Have 3 rides' }],
    rewards: { cash: 1500, xp: 250 } }),
  q({ id: 'c2_pretty', chapter: 2, title: 'Picture Perfect', giver: 'theo', focus: 'scenery',
    intro: [{ who: 'theo', text: 'Photos sell parks! Plant trees and flowers, and add some decorations. Scenery near rides makes them more exciting, too.' }],
    objectives: [{ type: 'scenery', target: 25, label: 'Place 25 pieces of scenery' }],
    rewards: { cash: 800, xp: 200, tickets: 2 } }),
  q({ id: 'c2_mechanic', chapter: 2, title: 'Wrench in the Works', giver: 'mabel', focus: 'staff',
    intro: [{ who: 'mabel', text: 'Rides wear out, and I can\'t be everywhere at once. Hire a mechanic to inspect and repair them.' }],
    objectives: [{ type: 'staff', param: 'mechanic', target: 1, label: 'Hire a mechanic' }],
    rewards: { cash: 500, xp: 120 } }),
  q({ id: 'c2_rating', chapter: 2, title: 'A Good Reputation', giver: 'theo',
    intro: [{ who: 'theo', text: 'Reviews are in! Let\'s get the park rating up to 400. Happy guests, clean paths and lots of rides all help.' }],
    objectives: [{ type: 'rating', target: 400, label: 'Reach a park rating of 400' }],
    rewards: { cash: 2000, xp: 300 } }),
  q({ id: 'c2_income', chapter: 2, title: 'In the Black', giver: 'mabel',
    intro: [{ who: 'mabel', text: 'Rosa always said a park that can\'t pay its bills can\'t make anyone smile. Earn $3,000 in a single month.' }],
    objectives: [{ type: 'month_income', target: 3000, label: 'Earn $3,000 in one month' }],
    rewards: { cash: 1500, xp: 350, tickets: 3 } }),
  // ---- chapter 3
  q({ id: 'c3_coaster', chapter: 3, title: 'The Rival', giver: 'victor', focus: 'coaster',
    intro: [{ who: 'victor', text: 'So this is the famous Bramblewood. Charming. Rustic. Doomed.', mood: 'smug' },
      { who: 'victor', text: 'MegaMax Leisure is opening MegaMax World down the road. When your guests leave you, my offer to buy this land will still stand.', mood: 'smug' },
      { who: 'mabel', text: 'Hmph! The nerve of that man. You know what Bramblewood needs? A roller coaster. Let\'s build a Junior Coaster.', mood: 'angry' }],
    objectives: [{ type: 'coaster_built', target: 1, label: 'Build and test a roller coaster' }],
    rewards: { cash: 3000, xp: 500, tickets: 3 },
    hint: 'Choose Coasters, place the station, then add track pieces until the circuit closes. Add a chain lift to climb hills.' }),
  q({ id: 'c3_thrills', chapter: 3, title: 'Real Thrills', giver: 'mabel',
    intro: [{ who: 'mabel', text: 'A coaster is only as good as the screams it gets. Get one with an excitement rating of at least 3.5, and open it.' }],
    objectives: [{ type: 'coaster_excitement', target: 3.5, label: 'Coaster with excitement 3.5+' }, { type: 'open_rides', target: 4, label: 'Have 4 open rides' }],
    rewards: { cash: 2000, xp: 400 } }),
  q({ id: 'c3_crowd', chapter: 3, title: 'Packed House', giver: 'theo',
    intro: [{ who: 'theo', text: 'The coaster is all over social media! Let\'s fill the park: 120 guests at once!', mood: 'happy' }],
    objectives: [{ type: 'guests', target: 120, label: 'Have 120 guests in the park' }],
    rewards: { cash: 2500, xp: 500, tickets: 2 } }),
  // ---- chapter 4
  q({ id: 'c4_lamps', chapter: 4, title: 'Lantern Festival', giver: 'mayor', focus: 'paths',
    intro: [{ who: 'mayor', text: 'Good day! Mayor Ines Okafor. Bramblewood\'s Summer Lantern Festival needs a new home, and your park is the talk of the town.' },
      { who: 'mayor', text: 'Light up the park. Lamps along the paths would be a wonderful start.', mood: 'happy' }],
    objectives: [{ type: 'lamps', target: 15, label: 'Place 15 lamps' }],
    rewards: { cash: 1000, xp: 300 } }),
  q({ id: 'c4_ferris', chapter: 4, title: 'A View From Above', giver: 'mayor', focus: 'gentle',
    intro: [{ who: 'mayor', text: 'Every great festival has a Ferris wheel. Imagine the view of the lanterns from the top!' }],
    objectives: [{ type: 'build', param: 'ferris', target: 1, label: 'Build a Ferris Wheel' }],
    rewards: { cash: 1500, xp: 400, tickets: 2 } }),
  q({ id: 'c4_mascot', chapter: 4, title: 'Bring in the Mascots', giver: 'theo', focus: 'staff',
    intro: [{ who: 'theo', text: 'I have an idea. Costumed mascots! Kids love them, and queues feel shorter when someone\'s dancing nearby.' }],
    objectives: [{ type: 'staff', param: 'entertainer', target: 1, label: 'Hire an entertainer' }],
    rewards: { cash: 800, xp: 200 } }),
  q({ id: 'c4_night', chapter: 4, title: 'Night of Lanterns', giver: 'mayor',
    intro: [{ who: 'mayor', text: 'The festival begins at dusk! Keep 100 guests in the park after 8 pm.' }],
    objectives: [{ type: 'night_guests', target: 100, label: 'Have 100 guests after 8 pm' }],
    outro: [{ who: 'mayor', text: 'What a night! The whole town is talking about Bramblewood.', mood: 'happy' }],
    rewards: { cash: 3000, xp: 600, tickets: 5 } }),
  // ---- chapter 5
  q({ id: 'c5_land', chapter: 5, title: 'Room to Grow', giver: 'theo', focus: 'land',
    intro: [{ who: 'theo', text: 'We\'re bursting at the seams! Let\'s buy more land and expand.' }],
    objectives: [{ type: 'land', target: 30, label: 'Buy 30 tiles of land' }],
    rewards: { cash: 2000, xp: 500 } }),
  q({ id: 'c5_clean', chapter: 5, title: 'Spick and Span', giver: 'mabel', focus: 'staff',
    intro: [{ who: 'mabel', text: 'More guests means more mess. Keep the paths spotless with 150 or more guests around.' }],
    objectives: [{ type: 'clean', target: 3, label: 'Under 3 dirty paths with 150+ guests' }],
    rewards: { cash: 1500, xp: 400, tickets: 2 } }),
  q({ id: 'c5_rating', chapter: 5, title: 'Three Stars', giver: 'theo',
    intro: [{ who: 'theo', text: 'Travel guides rate parks by stars. Three stars would put us on the map.' }],
    objectives: [{ type: 'stars', target: 3, label: 'Earn a 3-star park rating' }],
    rewards: { cash: 4000, xp: 800, tickets: 3 } }),
  q({ id: 'c5_loan', chapter: 5, title: 'Debt Free', giver: 'mabel',
    intro: [{ who: 'mabel', text: 'That bank loan has been hanging over this park since Rosa\'s day. Let\'s pay it off for good.' }],
    objectives: [{ type: 'loan', target: 0, label: 'Repay the loan in full' }],
    rewards: { xp: 600, tickets: 5 } }),
  // ---- chapter 6
  q({ id: 'c6_wooden', chapter: 6, title: 'Timber Thunder', giver: 'victor', focus: 'coaster',
    intro: [{ who: 'victor', text: 'MegaMax World opens next month: four stars and three coasters. Your little park won\'t last the season.', mood: 'smug' },
      { who: 'mabel', text: 'Thunder Hollow was a wooden coaster. Let\'s build its successor, and make it a scorcher!', mood: 'happy' }],
    objectives: [{ type: 'coaster_excitement', target: 5.5, label: 'Coaster with excitement 5.5+' }],
    rewards: { cash: 5000, xp: 1000, tickets: 5 } }),
  q({ id: 'c6_crowds', chapter: 6, title: 'Crowd Pleaser', giver: 'theo',
    intro: [{ who: 'theo', text: 'Let\'s show MegaMax what a real crowd looks like: 300 guests!' }],
    objectives: [{ type: 'guests', target: 300, label: 'Have 300 guests in the park' }],
    rewards: { cash: 4000, xp: 900, tickets: 3 } }),
  q({ id: 'c6_stars', chapter: 6, title: 'Four Stars', giver: 'mayor',
    intro: [{ who: 'mayor', text: 'The regional tourism board is visiting. Four stars would make Bramblewood the jewel of the county.' }],
    objectives: [{ type: 'stars', target: 4, label: 'Earn a 4-star park rating' }],
    outro: [{ who: 'victor', text: 'Four stars? Impossible... Enjoy it while it lasts.', mood: 'angry' }],
    rewards: { cash: 6000, xp: 1200, tickets: 8 } }),
  // ---- chapter 7
  q({ id: 'c7_loop', chapter: 7, title: 'Loop the Loop', giver: 'mabel', focus: 'coaster',
    intro: [{ who: 'mabel', text: 'Rosa sketched this on a napkin forty years ago: a steel coaster that loops right over the lake. It\'s time.', mood: 'happy' }],
    objectives: [{ type: 'coaster_inversion', target: 1, label: 'Coaster with a loop' }, { type: 'coaster_excitement', target: 6.5, label: 'Coaster with excitement 6.5+' }],
    rewards: { cash: 8000, xp: 1500, tickets: 8 } }),
  q({ id: 'c7_crowds', chapter: 7, title: 'The Biggest Day', giver: 'theo',
    intro: [{ who: 'theo', text: 'This is it: 600 guests at once. The biggest day in Bramblewood history!' }],
    objectives: [{ type: 'guests', target: 600, label: 'Have 600 guests in the park' }],
    rewards: { cash: 8000, xp: 1500, tickets: 5 } }),
  q({ id: 'c7_stars', chapter: 7, title: 'Five-Star Bramblewood', giver: 'mabel',
    intro: [{ who: 'mabel', text: 'One last mountain to climb, boss. Five stars.' }],
    objectives: [{ type: 'stars', target: 5, label: 'Earn a 5-star park rating' }],
    outro: [
      { who: 'victor', text: '...I came here to buy a park. I think I\'ll buy a ticket instead.', mood: 'sad' },
      { who: 'mabel', text: 'Five stars. Rosa would be over the moon.', mood: 'happy' },
      { who: 'rosa', text: 'I always knew you could do it. Now go and ride that coaster for me.', mood: 'happy' },
    ],
    rewards: { cash: 10000, xp: 2500, tickets: 15 } }),
];

// ------------------------------------------------------------------ side quests & daily tasks

export interface TaskTemplate {
  id: string;
  title: string;
  giver: CharId;
  make: (level: number, ctx: { foods: string[]; rides: string[] }) => { objectives: Objective[]; rewards: Rewards } | null;
}

export const SIDE_TEMPLATES: TaskTemplate[] = [
  { id: 'side_sell', title: 'Snack Attack', giver: 'theo', make: (l, c) => {
    if (!c.foods.length) return null;
    const item = c.foods[Math.floor(Math.random() * c.foods.length)];
    const n = 20 + l * 6;
    return { objectives: [{ type: 'sell', param: item, target: n, label: `Sell ${n} ${item === 'icecream' ? 'ice creams' : item + 's'}` }], rewards: { cash: 300 + l * 60, xp: 120 + l * 20 } };
  } },
  { id: 'side_trees', title: 'Green Thumb', giver: 'mabel', make: (l) => {
    const n = 10 + l * 2;
    return { objectives: [{ type: 'trees', target: n, label: `Plant ${n} trees and plants` }], rewards: { cash: 200 + l * 40, xp: 100 + l * 15, tickets: 1 } };
  } },
  { id: 'side_riders', title: 'Ride Rush', giver: 'theo', make: (l, c) => {
    if (!c.rides.length) return null;
    const r = c.rides[Math.floor(Math.random() * c.rides.length)];
    const n = 40 + l * 10;
    return { objectives: [{ type: 'riders', param: r, target: n, label: `Give ${n} rides on any ${r === 'coaster' ? 'coaster' : 'ride of that type'}` }], rewards: { cash: 400 + l * 60, xp: 150 + l * 20 } };
  } },
  { id: 'side_sweep', title: 'Clean Sweep', giver: 'mabel', make: (l) => {
    const n = 25 + l * 5;
    return { objectives: [{ type: 'swept', target: n, label: `Sweep up ${n} pieces of litter` }], rewards: { cash: 250 + l * 40, xp: 110 + l * 15 } };
  } },
  { id: 'side_income', title: 'Money Maker', giver: 'theo', make: (l) => {
    const n = Math.round((2000 + l * 900) / 100) * 100;
    return { objectives: [{ type: 'month_income', target: n, label: `Earn $${n.toLocaleString()} in one month` }], rewards: { xp: 200 + l * 30, tickets: 2 } };
  } },
  { id: 'side_happy', title: 'Smiles All Round', giver: 'mayor', make: (l) => ({ objectives: [{ type: 'happiness', target: 75, label: 'Average guest happiness of 75%+' }], rewards: { cash: 500 + l * 50, xp: 150 + l * 20, tickets: 1 } }) },
];

export const DAILY_TEMPLATES: TaskTemplate[] = [
  { id: 'd_drinks', title: 'Thirsty Work', giver: 'theo', make: (l) => {
    const n = 12 + l * 2;
    return { objectives: [{ type: 'sell', param: 'drinks', target: n, label: `Sell ${n} drinks` }], rewards: { cash: 150 + l * 20, xp: 60 + l * 8 } };
  } },
  { id: 'd_food', title: 'Lunch Rush', giver: 'mabel', make: (l) => {
    const n = 12 + l * 2;
    return { objectives: [{ type: 'sell', param: 'food', target: n, label: `Sell ${n} meals or snacks` }], rewards: { cash: 150 + l * 20, xp: 60 + l * 8 } };
  } },
  { id: 'd_riders', title: 'Busy Day', giver: 'theo', make: (l) => {
    const n = 30 + l * 6;
    return { objectives: [{ type: 'riders', param: 'any', target: n, label: `Give ${n} rides` }], rewards: { cash: 200 + l * 25, xp: 70 + l * 8 } };
  } },
  { id: 'd_scenery', title: 'Spruce It Up', giver: 'mabel', make: () => ({ objectives: [{ type: 'scenery', param: 'delta', target: 5, label: 'Place 5 new pieces of scenery' }], rewards: { cash: 120, xp: 50 } }) },
  { id: 'd_sweep', title: 'Tidy Paths', giver: 'mabel', make: (l) => {
    const n = 10 + l * 2;
    return { objectives: [{ type: 'swept', target: n, label: `Sweep up ${n} pieces of litter` }], rewards: { cash: 120 + l * 15, xp: 50 + l * 6 } };
  } },
  { id: 'd_guests', title: 'Welcome Wagon', giver: 'theo', make: (l) => {
    const n = 25 + l * 10;
    return { objectives: [{ type: 'total_guests', param: 'delta', target: n, label: `Welcome ${n} new guests` }], rewards: { cash: 150 + l * 25, xp: 60 + l * 8 } };
  } },
];

// ------------------------------------------------------------------ achievements

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  tickets: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_ride', name: 'Opening Act', desc: 'Open your first ride.', icon: 'ticket', tickets: 1 },
  { id: 'fireworks', name: 'Light Up the Sky', desc: 'Put on a fireworks show.', icon: 'sparkle', tickets: 2 },
  { id: 'fully_loaded', name: 'Fully Loaded', desc: 'Install every upgrade on one ride.', icon: 'wrench', tickets: 3 },
  { id: 'first_coaster', name: 'Coaster Tycoon', desc: 'Build and test a roller coaster.', icon: 'coaster', tickets: 2 },
  { id: 'guests_100', name: 'Crowd Pleaser', desc: 'Have 100 guests in the park.', icon: 'people', tickets: 1 },
  { id: 'guests_500', name: 'Packed!', desc: 'Have 500 guests in the park.', icon: 'people', tickets: 3 },
  { id: 'guests_1000', name: 'Mega Park', desc: 'Have 1,000 guests in the park.', icon: 'people', tickets: 5 },
  { id: 'total_10k', name: 'Ten Thousand Smiles', desc: 'Welcome 10,000 guests in total.', icon: 'smile', tickets: 5 },
  { id: 'cash_50k', name: 'Nest Egg', desc: 'Have $50,000 in the bank.', icon: 'cash', tickets: 2 },
  { id: 'cash_250k', name: 'Tycoon', desc: 'Have $250,000 in the bank.', icon: 'cash', tickets: 5 },
  { id: 'stars_3', name: 'Rising Star', desc: 'Earn a 3-star rating.', icon: 'star', tickets: 2 },
  { id: 'stars_5', name: 'Superstar', desc: 'Earn a 5-star rating.', icon: 'star', tickets: 5 },
  { id: 'rides_10', name: 'Ride Collector', desc: 'Have 10 rides.', icon: 'ferris', tickets: 2 },
  { id: 'rides_20', name: 'Ride Empire', desc: 'Have 20 rides.', icon: 'ferris', tickets: 4 },
  { id: 'trees_100', name: 'Arborist', desc: 'Plant 100 trees and plants.', icon: 'tree', tickets: 2 },
  { id: 'scenery_300', name: 'Landscape Artist', desc: 'Place 300 pieces of scenery.', icon: 'flower', tickets: 3 },
  { id: 'staff_10', name: 'Dream Team', desc: 'Employ 10 staff.', icon: 'staff', tickets: 2 },
  { id: 'looper', name: 'Head Over Heels', desc: 'Build a coaster with a loop.', icon: 'loop', tickets: 3 },
  { id: 'speed', name: 'Speed Demon', desc: 'Build a coaster faster than 90 km/h.', icon: 'bolt', tickets: 3 },
  { id: 'airtime', name: 'Floater', desc: 'Build a coaster with 3+ seconds of airtime.', icon: 'feather', tickets: 3 },
  { id: 'clean', name: 'Spotless', desc: 'No litter at all with 300+ guests.', icon: 'broom', tickets: 2 },
  { id: 'night', name: 'Night Owl', desc: 'Have 200 guests in the park after dark.', icon: 'moon', tickets: 2 },
  { id: 'happy', name: 'Pure Joy', desc: 'Average happiness of 85% with 300+ guests.', icon: 'smile', tickets: 4 },
  { id: 'land', name: 'Land Baron', desc: 'Buy 200 tiles of land.', icon: 'land', tickets: 3 },
  { id: 'level_10', name: 'Seasoned Manager', desc: 'Reach level 10.', icon: 'level', tickets: 3 },
  { id: 'level_20', name: 'Park Legend', desc: 'Reach level 20.', icon: 'level', tickets: 5 },
  { id: 'level_30', name: 'Hall of Fame', desc: 'Reach level 30.', icon: 'crown', tickets: 10 },
  { id: 'award', name: 'Award Winner', desc: 'Win a park award.', icon: 'trophy', tickets: 2 },
  { id: 'story', name: 'Rosa\'s Dream', desc: 'Complete the story campaign.', icon: 'heart', tickets: 10 },
];

// ------------------------------------------------------------------ golden ticket boosts

export interface BoostDef {
  id: string;
  name: string;
  desc: string;
  tickets: number;
  icon: string;
}

export const BOOSTS: BoostDef[] = [
  { id: 'repair', name: 'Speedy Repairs', desc: 'Instantly repair every broken ride.', tickets: 2, icon: 'wrench' },
  { id: 'sun', name: 'Sunshine Charm', desc: 'Guaranteed sunny weather for 3 days.', tickets: 4, icon: 'sun' },
  { id: 'blitz', name: 'Marketing Blitz', desc: 'Double guest arrivals for 2 days.', tickets: 6, icon: 'megaphone' },
  { id: 'cash', name: 'Cash Infusion', desc: 'Receive $5,000 immediately.', tickets: 8, icon: 'cash' },
  { id: 'celebrity', name: 'Celebrity Visit', desc: 'A famous guest visits: everyone in the park cheers up and crowds follow for a day.', tickets: 10, icon: 'star' },
];

export const MAX_LEVEL = 30;
export function xpForLevel(level: number): number {
  return Math.round(100 + 60 * Math.pow(level, 1.45));
}
