/**
 * Game data: items, shops, rides, scenery and staff definitions.
 */

export interface ItemDef {
  id: string;
  name: string;
  price: number; // default selling price
  cost: number; // stock cost per unit
  kind: 'food' | 'drink' | 'merch' | 'service';
  hunger?: number; // reduces hunger by
  thirst?: number; // reduces thirst by (negative = makes thirsty)
  energy?: number;
  carry?: 'balloon' | 'hat' | 'umbrella' | 'map' | 'food' | 'drink' | 'plush';
  litter?: boolean;
  hot?: boolean; // sells better in heat
  cold?: boolean; // sells better in cold
  rain?: boolean;
  consumeTime?: number; // seconds of eating/drinking
  color?: number;
}

export const ITEMS: Record<string, ItemDef> = {
  burger: { id: 'burger', name: 'Burger', price: 4.5, cost: 1.5, kind: 'food', hunger: 70, thirst: -10, carry: 'food', litter: true, consumeTime: 40, color: 0xb06a2a },
  pizza: { id: 'pizza', name: 'Pizza Slice', price: 4.0, cost: 1.2, kind: 'food', hunger: 60, thirst: -8, carry: 'food', litter: true, consumeTime: 35, color: 0xe8b04a },
  hotdog: { id: 'hotdog', name: 'Hot Dog', price: 3.5, cost: 1.0, kind: 'food', hunger: 55, thirst: -8, carry: 'food', litter: true, consumeTime: 30, color: 0xc0502a },
  fries: { id: 'fries', name: 'Fries', price: 3.0, cost: 0.7, kind: 'food', hunger: 40, thirst: -15, carry: 'food', litter: true, consumeTime: 30, color: 0xf0c850 },
  icecream: { id: 'icecream', name: 'Ice Cream', price: 2.5, cost: 0.6, kind: 'food', hunger: 25, thirst: 15, carry: 'food', litter: true, hot: true, consumeTime: 25, color: 0xf4d8e8 },
  cottoncandy: { id: 'cottoncandy', name: 'Cotton Candy', price: 2.5, cost: 0.4, kind: 'food', hunger: 20, thirst: -10, carry: 'food', litter: true, consumeTime: 30, color: 0xff9ad0 },
  popcorn: { id: 'popcorn', name: 'Popcorn', price: 2.5, cost: 0.5, kind: 'food', hunger: 30, thirst: -15, carry: 'food', litter: true, consumeTime: 40, color: 0xfff2c0 },
  soda: { id: 'soda', name: 'Soda', price: 2.0, cost: 0.4, kind: 'drink', thirst: 65, carry: 'drink', litter: true, hot: true, consumeTime: 25, color: 0xd03030 },
  lemonade: { id: 'lemonade', name: 'Lemonade', price: 2.5, cost: 0.5, kind: 'drink', thirst: 70, carry: 'drink', litter: true, hot: true, consumeTime: 25, color: 0xf8e060 },
  coffee: { id: 'coffee', name: 'Coffee', price: 2.5, cost: 0.5, kind: 'drink', thirst: 35, energy: 25, carry: 'drink', litter: true, cold: true, consumeTime: 30, color: 0x6a4030 },
  cocoa: { id: 'cocoa', name: 'Hot Chocolate', price: 2.5, cost: 0.5, kind: 'drink', thirst: 35, energy: 10, carry: 'drink', litter: true, cold: true, consumeTime: 30, color: 0x7a4a30 },
  balloon: { id: 'balloon', name: 'Balloon', price: 3.0, cost: 0.7, kind: 'merch', carry: 'balloon', color: 0xe04040 },
  hat: { id: 'hat', name: 'Sun Hat', price: 6.0, cost: 2.0, kind: 'merch', carry: 'hat', hot: true, color: 0xf0e0a0 },
  plush: { id: 'plush', name: 'Plush Toy', price: 9.0, cost: 3.0, kind: 'merch', carry: 'plush', color: 0xc08050 },
  umbrella: { id: 'umbrella', name: 'Umbrella', price: 8.0, cost: 3.0, kind: 'merch', carry: 'umbrella', rain: true, color: 0x3060c0 },
  map: { id: 'map', name: 'Park Map', price: 1.0, cost: 0.2, kind: 'merch', carry: 'map', color: 0xf0f0e0 },
  toilet: { id: 'toilet', name: 'Restroom Use', price: 0, cost: 0, kind: 'service' },
  firstaid: { id: 'firstaid', name: 'First Aid', price: 0, cost: 0, kind: 'service' },
  cash: { id: 'cash', name: 'Cash Withdrawal', price: 0, cost: 0, kind: 'service' },
};

export type ObjKind = 'shop' | 'ride' | 'scenery' | 'tree';

export interface BaseDef {
  id: string;
  name: string;
  kind: ObjKind;
  cost: number;
  w: number; // footprint along X at rot 0
  d: number; // footprint along Z at rot 0
  /** Golden Ticket price for premium items (in addition to cash cost) */
  tickets?: number;
  desc: string;
  icon: string;
  group: string; // build menu group
}

export interface ShopDef extends BaseDef {
  kind: 'shop';
  items: string[];
  facility?: 'toilet' | 'firstaid' | 'atm';
  capacity: number; // concurrent customers
  serviceTime: number; // seconds per customer
  upkeep: number; // per month
  signText: string;
}

export interface RideDef extends BaseDef {
  kind: 'ride';
  rideType: 'flat' | 'tracked';
  capacity: number;
  cycle: number; // seconds of ride operation
  excitement: number;
  intensity: number;
  nausea: number;
  runningCost: number; // per month
  reliability: number; // 0..1 base
  price: number; // default ticket
  height: number; // approx max height (m) for clearance
  /** entrance & exit local tiles (relative to footprint at rot 0, outside it) with facing dir */
  entrance: [number, number];
  exit: [number, number];
}

export interface SceneryDef extends BaseDef {
  kind: 'scenery' | 'tree';
  species?: string;
  sceneryValue: number; // contributes to scenery rating
  quarter?: boolean; // small object allowed with random offset
}

export type AnyDef = ShopDef | RideDef | SceneryDef;

// ------------------------------------------------------------------ shops

const shop = (d: Omit<ShopDef, 'kind' | 'group'> & { group?: string }): ShopDef => ({ kind: 'shop', group: d.facility ? 'facilities' : 'shops', ...d });

export const SHOPS: ShopDef[] = [
  shop({ id: 'burger', name: 'Burger Grill', cost: 900, w: 1, d: 1, items: ['burger', 'soda'], capacity: 3, serviceTime: 6, upkeep: 40, signText: 'BURGERS', icon: 'burger', desc: 'Flame-grilled burgers. A filling meal for hungry guests.' }),
  shop({ id: 'pizza', name: 'Pizza Stand', cost: 850, w: 1, d: 1, items: ['pizza'], capacity: 3, serviceTime: 5, upkeep: 35, signText: 'PIZZA', icon: 'pizza', desc: 'Hot slices straight from the oven.' }),
  shop({ id: 'hotdog', name: 'Hot Dog Cart', cost: 700, w: 1, d: 1, items: ['hotdog'], capacity: 2, serviceTime: 4, upkeep: 30, signText: 'HOT DOGS', icon: 'hotdog', desc: 'Classic hot dogs with mustard and ketchup.' }),
  shop({ id: 'fries', name: 'Fries Shack', cost: 650, w: 1, d: 1, items: ['fries'], capacity: 3, serviceTime: 4, upkeep: 30, signText: 'FRIES', icon: 'fries', desc: 'Crispy salted fries. Makes guests thirsty.' }),
  shop({ id: 'popcorn', name: 'Popcorn Wagon', cost: 600, w: 1, d: 1, items: ['popcorn'], capacity: 2, serviceTime: 3, upkeep: 25, signText: 'POPCORN', icon: 'popcorn', desc: 'Freshly popped, buttery popcorn.' }),
  shop({ id: 'icecream', name: 'Ice Cream Parlor', cost: 750, w: 1, d: 1, items: ['icecream'], capacity: 3, serviceTime: 4, upkeep: 30, signText: 'ICE CREAM', icon: 'icecream', desc: 'Cool treats. Sells best on hot days.' }),
  shop({ id: 'cottoncandy', name: 'Cotton Candy', cost: 600, w: 1, d: 1, items: ['cottoncandy'], capacity: 2, serviceTime: 4, upkeep: 25, signText: 'CANDY', icon: 'candy', desc: 'Fluffy spun sugar on a stick.' }),
  shop({ id: 'drinks', name: 'Soda Fountain', cost: 650, w: 1, d: 1, items: ['soda', 'lemonade'], capacity: 3, serviceTime: 3, upkeep: 25, signText: 'DRINKS', icon: 'drink', desc: 'Ice cold sodas and lemonade.' }),
  shop({ id: 'coffee', name: 'Coffee Cart', cost: 700, w: 1, d: 1, items: ['coffee', 'cocoa'], capacity: 2, serviceTime: 5, upkeep: 30, signText: 'COFFEE', icon: 'coffee', desc: 'Coffee and hot chocolate. Popular on cold days.' }),
  shop({ id: 'balloons', name: 'Balloon Stall', cost: 550, w: 1, d: 1, items: ['balloon'], capacity: 2, serviceTime: 3, upkeep: 20, signText: 'BALLOONS', icon: 'balloon', desc: 'Colorful helium balloons guests carry around the park.' }),
  shop({ id: 'hats', name: 'Hat Shop', cost: 800, w: 1, d: 1, items: ['hat'], capacity: 2, serviceTime: 5, upkeep: 30, signText: 'HATS', icon: 'hat', desc: 'Sun hats. Guests wear them proudly.' }),
  shop({ id: 'souvenir', name: 'Souvenir Shop', cost: 1600, w: 2, d: 2, items: ['plush', 'hat', 'balloon'], capacity: 5, serviceTime: 7, upkeep: 60, signText: 'SOUVENIRS', icon: 'gift', desc: 'Plush toys and keepsakes. High profit per sale.' }),
  shop({ id: 'info', name: 'Info Kiosk', cost: 700, w: 1, d: 1, items: ['map', 'umbrella'], capacity: 2, serviceTime: 4, upkeep: 25, signText: 'INFO', icon: 'info', desc: 'Park maps help lost guests. Umbrellas sell well in rain.' }),
  shop({ id: 'restroom', name: 'Restrooms', cost: 800, w: 1, d: 1, items: ['toilet'], facility: 'toilet', capacity: 4, serviceTime: 10, upkeep: 35, signText: 'RESTROOMS', icon: 'toilet', desc: 'Essential. Guests will leave if they can\'t find one.' }),
  shop({ id: 'firstaid', name: 'First Aid', cost: 900, w: 1, d: 1, items: ['firstaid'], facility: 'firstaid', capacity: 3, serviceTime: 20, upkeep: 45, signText: 'FIRST AID', icon: 'firstaid', desc: 'Nauseous guests recover here instead of leaving.' }),
  shop({ id: 'atm', name: 'Cash Machine', cost: 500, w: 1, d: 1, items: ['cash'], facility: 'atm', capacity: 1, serviceTime: 5, upkeep: 15, signText: 'ATM', icon: 'atm', desc: 'Guests who run out of money can withdraw more.' }),
];

// ------------------------------------------------------------------ rides

const ride = (d: Omit<RideDef, 'kind' | 'rideType'> & { rideType?: 'flat' | 'tracked' }): RideDef => ({ kind: 'ride', rideType: 'flat', ...d });

export const RIDES: RideDef[] = [
  ride({ id: 'carousel', name: 'Grand Carousel', group: 'gentle', cost: 3400, w: 3, d: 3, capacity: 24, cycle: 55, excitement: 2.1, intensity: 1.1, nausea: 0.7, runningCost: 45, reliability: 0.92, price: 1.5, height: 9, entrance: [0, 3], exit: [2, 3], icon: 'carousel', desc: 'Hand-painted horses circle beneath a glittering canopy.' }),
  ride({ id: 'ferris', name: 'Ferris Wheel', group: 'gentle', cost: 5200, w: 2, d: 5, capacity: 32, cycle: 90, excitement: 2.7, intensity: 1.0, nausea: 0.4, runningCost: 55, reliability: 0.9, price: 2, height: 26, entrance: [0, 5], exit: [1, 5], icon: 'ferris', desc: 'A towering wheel with panoramic views over the park.' }),
  ride({ id: 'cups', name: 'Spinning Teacups', group: 'gentle', cost: 3800, w: 3, d: 3, capacity: 24, cycle: 50, excitement: 2.5, intensity: 2.2, nausea: 3.1, runningCost: 45, reliability: 0.9, price: 1.5, height: 6, entrance: [0, 3], exit: [2, 3], icon: 'cups', desc: 'Giant teacups spin on a turning platform. Dizzying fun.' }),
  ride({ id: 'obstower', name: 'Observation Tower', group: 'gentle', cost: 6400, w: 2, d: 2, capacity: 20, cycle: 80, excitement: 3.0, intensity: 1.4, nausea: 0.4, runningCost: 60, reliability: 0.88, price: 2, height: 42, entrance: [0, 2], exit: [1, 2], icon: 'tower', desc: 'A rotating cabin climbs a tall spire for spectacular views.' }),
  ride({ id: 'haunted', name: 'Haunted Manor', group: 'gentle', cost: 5600, w: 3, d: 3, capacity: 16, cycle: 75, excitement: 3.2, intensity: 1.6, nausea: 0.5, runningCost: 55, reliability: 0.9, price: 2, height: 12, entrance: [0, 3], exit: [2, 3], icon: 'ghost', desc: 'A spooky dark ride through a creaking old mansion.' }),
  ride({ id: 'swings', name: 'Wave Swinger', group: 'thrill', cost: 6800, w: 4, d: 4, capacity: 24, cycle: 70, excitement: 3.9, intensity: 3.3, nausea: 2.6, runningCost: 65, reliability: 0.88, price: 2.5, height: 13, entrance: [1, 4], exit: [2, 4], icon: 'swings', desc: 'Chairs on long chains fly outward as the crown tilts and spins.' }),
  ride({ id: 'droptower', name: 'Sky Drop', group: 'thrill', cost: 12500, w: 2, d: 2, capacity: 12, cycle: 55, excitement: 5.4, intensity: 6.6, nausea: 2.2, runningCost: 110, reliability: 0.85, price: 3.5, height: 58, entrance: [0, 2], exit: [1, 2], icon: 'drop', desc: 'Riders are hoisted 55 meters and dropped in free fall.' }),
  ride({ id: 'ship', name: 'Pirate Pendulum', group: 'thrill', cost: 7200, w: 3, d: 5, capacity: 30, cycle: 70, excitement: 4.3, intensity: 4.1, nausea: 3.5, runningCost: 70, reliability: 0.88, price: 2.5, height: 15, entrance: [0, 5], exit: [2, 5], icon: 'ship', desc: 'A galleon swings higher and higher until riders feel weightless.' }),
  ride({ id: 'scrambler', name: 'Scrambler', group: 'thrill', cost: 6300, w: 4, d: 4, capacity: 24, cycle: 60, excitement: 3.7, intensity: 3.6, nausea: 4.1, runningCost: 60, reliability: 0.88, price: 2.5, height: 6, entrance: [1, 4], exit: [2, 4], icon: 'scrambler', desc: 'Three spinning arms whip cars past each other in near misses.' }),
  ride({ id: 'bumper', name: 'Bumper Cars', group: 'thrill', cost: 5600, w: 4, d: 4, capacity: 12, cycle: 90, excitement: 3.3, intensity: 2.4, nausea: 1.0, runningCost: 55, reliability: 0.9, price: 2, height: 7, entrance: [1, 4], exit: [2, 4], icon: 'bumper', desc: 'Sparks fly as guests bash into each other in electric cars.' }),
];

// ------------------------------------------------------------------ coaster styles

export interface CoasterStyle {
  id: string;
  name: string;
  costPerPiece: number;
  stationCost: number;
  inversions: boolean;
  steep: boolean;
  maxCars: number;
  seatsPerCar: number;
  railColor: number;
  supportColor: number;
  carColor: number;
  desc: string;
  icon: string;
  friction: number;
  runningCost: number;
  reliability: number;
  /** boats float in a water channel */
  water?: boolean;
  /** speed (m/s) the water current carries boats at on level or falling track */
  flow?: number;
  /** banked turns allowed (default true) */
  banking?: boolean;
  /** launch boosters allowed (default true) */
  boosters?: boolean;
  /** most trains/boats on the circuit at once (default 3) */
  maxTrains?: number;
}

export const COASTERS: CoasterStyle[] = [
  { id: 'junior', name: 'Junior Coaster', costPerPiece: 70, stationCost: 1200, inversions: false, steep: false, maxCars: 6, seatsPerCar: 4, railColor: 0xe8483a, supportColor: 0xf2c94c, carColor: 0x3a8ee8, desc: 'Gentle family coaster. No steep drops or inversions.', icon: 'coaster', friction: 0.012, runningCost: 60, reliability: 0.9 },
  { id: 'steel', name: 'Steel Looper', costPerPiece: 120, stationCost: 2000, inversions: true, steep: true, maxCars: 8, seatsPerCar: 4, railColor: 0x2f6fd6, supportColor: 0xe9e9ee, carColor: 0xd83a3a, desc: 'Tubular steel track capable of loops, steep drops and high speeds.', icon: 'loop', friction: 0.008, runningCost: 110, reliability: 0.85 },
  { id: 'flume', name: 'Log Flume', costPerPiece: 80, stationCost: 1500, inversions: false, steep: true, maxCars: 1, seatsPerCar: 4, railColor: 0x8a5a32, supportColor: 0x6e4b2c, carColor: 0x7a4a26, desc: 'Hollow logs drift along a wooden water channel, climb a lift and plunge into a huge splash. Big hit on hot days.', icon: 'flume', friction: 0.02, runningCost: 70, reliability: 0.9, water: true, flow: 2.8, banking: false, boosters: false, maxTrains: 5 },
  { id: 'wooden', name: 'Wooden Coaster', costPerPiece: 95, stationCost: 1700, inversions: false, steep: true, maxCars: 7, seatsPerCar: 4, railColor: 0x9a6a3a, supportColor: 0xb88a58, carColor: 0x8a2a2a, desc: 'A rattling classic on a lattice of timber. Steep drops, lots of airtime.', icon: 'wooden', friction: 0.014, runningCost: 90, reliability: 0.86 },
];

// ------------------------------------------------------------------ scenery

const sc = (d: Omit<SceneryDef, 'kind'> & { kind?: 'scenery' | 'tree' }): SceneryDef => ({ kind: 'scenery', ...d });

export const SCENERY: SceneryDef[] = [
  sc({ id: 'tree_oak', kind: 'tree', species: 'oak', name: 'Oak Tree', cost: 45, w: 1, d: 1, sceneryValue: 3, group: 'trees', icon: 'tree', desc: 'A broad, shady oak.' }),
  sc({ id: 'tree_maple', kind: 'tree', species: 'maple', name: 'Maple Tree', cost: 50, w: 1, d: 1, sceneryValue: 3, group: 'trees', icon: 'tree', desc: 'Brilliant red in autumn.' }),
  sc({ id: 'tree_birch', kind: 'tree', species: 'birch', name: 'Silver Birch', cost: 40, w: 1, d: 1, sceneryValue: 3, group: 'trees', icon: 'tree', desc: 'Slender white-barked tree.' }),
  sc({ id: 'tree_pine', kind: 'tree', species: 'pine', name: 'Pine Tree', cost: 40, w: 1, d: 1, sceneryValue: 3, group: 'trees', icon: 'pine', desc: 'Evergreen conifer.' }),
  sc({ id: 'tree_cypress', kind: 'tree', species: 'cypress', name: 'Cypress', cost: 45, w: 1, d: 1, sceneryValue: 3, group: 'trees', icon: 'pine', desc: 'Tall, columnar evergreen.' }),
  sc({ id: 'tree_palm', kind: 'tree', species: 'palm', name: 'Palm Tree', cost: 60, w: 1, d: 1, sceneryValue: 4, group: 'trees', icon: 'palm', desc: 'Tropical palm.' }),
  sc({ id: 'tree_cherry', kind: 'tree', species: 'cherry', name: 'Cherry Blossom', cost: 70, w: 1, d: 1, sceneryValue: 5, group: 'trees', icon: 'blossom', desc: 'Covered in pink blossom every spring.' }),
  sc({ id: 'bush', kind: 'tree', species: 'bush', name: 'Bush', cost: 15, w: 1, d: 1, sceneryValue: 1, group: 'plants', icon: 'bush', desc: 'A rounded shrub.', quarter: true }),
  sc({ id: 'flowerbush', kind: 'tree', species: 'flowerbush', name: 'Flowering Shrub', cost: 25, w: 1, d: 1, sceneryValue: 2, group: 'plants', icon: 'flower', desc: 'Blooms pink in spring.', quarter: true }),
  sc({ id: 'hedge', kind: 'tree', species: 'hedge', name: 'Hedge', cost: 20, w: 1, d: 1, sceneryValue: 1, group: 'plants', icon: 'hedge', desc: 'Neatly trimmed hedge block.' }),
  sc({ id: 'flowerbed_red', name: 'Tulip Bed', cost: 30, w: 1, d: 1, sceneryValue: 3, group: 'plants', icon: 'flower', desc: 'A raised bed of red tulips.' }),
  sc({ id: 'flowerbed_yellow', name: 'Daffodil Bed', cost: 30, w: 1, d: 1, sceneryValue: 3, group: 'plants', icon: 'flower', desc: 'Cheerful yellow daffodils.' }),
  sc({ id: 'flowerbed_mixed', name: 'Wildflower Bed', cost: 35, w: 1, d: 1, sceneryValue: 3, group: 'plants', icon: 'flower', desc: 'A colorful mix of wildflowers.' }),
  sc({ id: 'planter', name: 'Stone Planter', cost: 40, w: 1, d: 1, sceneryValue: 2, group: 'plants', icon: 'planter', desc: 'Urn-shaped planter overflowing with flowers.', quarter: true }),
  sc({ id: 'rock_small', name: 'Boulder', cost: 20, w: 1, d: 1, sceneryValue: 1, group: 'rocks', icon: 'rock', desc: 'A weathered boulder.', quarter: true }),
  sc({ id: 'rock_large', name: 'Rock Outcrop', cost: 45, w: 1, d: 1, sceneryValue: 2, group: 'rocks', icon: 'rock', desc: 'A large cluster of rocks.' }),
  sc({ id: 'fountain', name: 'Grand Fountain', cost: 650, w: 2, d: 2, sceneryValue: 12, group: 'ornaments', icon: 'fountain', desc: 'A tiered fountain with dancing jets of water.' }),
  sc({ id: 'birdbath', name: 'Garden Fountain', cost: 180, w: 1, d: 1, sceneryValue: 5, group: 'ornaments', icon: 'fountain', desc: 'A small bubbling fountain.' }),
  sc({ id: 'statue_hero', name: 'Founder Statue', cost: 350, w: 1, d: 1, sceneryValue: 7, group: 'ornaments', icon: 'statue', desc: 'A bronze figure on a marble plinth.' }),
  sc({ id: 'statue_spiral', name: 'Spiral Sculpture', cost: 300, w: 1, d: 1, sceneryValue: 6, group: 'ornaments', icon: 'statue', desc: 'A gleaming modern spiral.' }),
  sc({ id: 'statue_globe', name: 'Globe Monument', cost: 420, w: 1, d: 1, sceneryValue: 8, group: 'ornaments', icon: 'globe', desc: 'A slowly spinning steel globe.' }),
  sc({ id: 'clocktower', name: 'Clock Tower', cost: 900, w: 1, d: 1, sceneryValue: 10, group: 'ornaments', icon: 'clock', desc: 'A Victorian clock tower that shows the park time.' }),
  sc({ id: 'gazebo', name: 'Bandstand', cost: 1100, w: 2, d: 2, sceneryValue: 10, group: 'ornaments', icon: 'gazebo', desc: 'An ornate bandstand with a domed roof.' }),
  sc({ id: 'flagpole', name: 'Flag Pole', cost: 60, w: 1, d: 1, sceneryValue: 2, group: 'ornaments', icon: 'flag', desc: 'A tall pole flying the park flag.', quarter: true }),
  sc({ id: 'topiary', name: 'Spiral Topiary', cost: 90, w: 1, d: 1, sceneryValue: 4, group: 'plants', icon: 'topiary', desc: 'A hedge clipped into a spiral.', quarter: true }),
  sc({ id: 'lamppost', name: 'Garden Lamp', cost: 70, w: 1, d: 1, sceneryValue: 2, group: 'ornaments', icon: 'lamp', desc: 'A freestanding lamp for gardens and plazas.', quarter: true }),
  sc({ id: 'barrels', name: 'Pirate Barrels', cost: 80, w: 1, d: 1, sceneryValue: 3, group: 'theming', icon: 'barrel', desc: 'A stack of old cargo barrels and crates.', quarter: true }),
  sc({ id: 'rocket', name: 'Rocket Statue', cost: 400, w: 1, d: 1, sceneryValue: 7, group: 'theming', icon: 'rocket', desc: 'A retro rocket ready for lift-off.' }),
  sc({ id: 'pumpkins', name: 'Pumpkin Patch', cost: 60, w: 1, d: 1, sceneryValue: 3, group: 'theming', icon: 'pumpkin', desc: 'Giant pumpkins. Spooky in the evening.' }),
  sc({ id: 'goldstatue', name: 'Golden Mascot', cost: 500, tickets: 15, w: 1, d: 1, sceneryValue: 16, group: 'premium', icon: 'star', desc: 'A gleaming golden statue of the park mascot. Guests love it.' }),
  sc({ id: 'crystalfountain', name: 'Crystal Fountain', cost: 900, tickets: 25, w: 2, d: 2, sceneryValue: 24, group: 'premium', icon: 'fountain', desc: 'A dazzling fountain of glass and light that glows at night.' }),
  sc({ id: 'archway', name: 'Floral Archway', cost: 300, tickets: 8, w: 1, d: 1, sceneryValue: 10, group: 'premium', icon: 'flower', desc: 'An arch of climbing roses. Couples stop for photos.' }),
  sc({ id: 'tiki', name: 'Tiki Torches', cost: 70, w: 1, d: 1, sceneryValue: 3, group: 'theming', icon: 'torch', desc: 'Flickering torches for a tropical look.', quarter: true }),
];

// ------------------------------------------------------------------ fences

export interface FenceDef {
  id: number;
  name: string;
  cost: number;
  icon: string;
}
export const FENCES: FenceDef[] = [
  { id: 1, name: 'Picket Fence', cost: 12, icon: 'fence' },
  { id: 2, name: 'Iron Railing', cost: 18, icon: 'railing' },
  { id: 3, name: 'Brick Wall', cost: 24, icon: 'wall' },
  { id: 4, name: 'Stone Wall', cost: 26, icon: 'wall' },
  { id: 5, name: 'Hedge Row', cost: 16, icon: 'hedge' },
];
export const BOUNDARY_FENCE = 6;

// ------------------------------------------------------------------ staff

export type StaffType = 'handyman' | 'mechanic' | 'security' | 'entertainer';
export interface StaffDef {
  id: StaffType;
  name: string;
  wage: number; // per month
  hireCost: number;
  color: number;
  desc: string;
  icon: string;
}
export const STAFF: Record<StaffType, StaffDef> = {
  handyman: { id: 'handyman', name: 'Handyman', wage: 500, hireCost: 100, color: 0x3e8e4e, desc: 'Sweeps paths, empties bins and waters gardens.', icon: 'broom' },
  mechanic: { id: 'mechanic', name: 'Mechanic', wage: 800, hireCost: 150, color: 0x2e5fa8, desc: 'Inspects rides and repairs breakdowns.', icon: 'wrench' },
  security: { id: 'security', name: 'Security Guard', wage: 600, hireCost: 120, color: 0x30343e, desc: 'Deters vandalism by unhappy guests.', icon: 'shield' },
  entertainer: { id: 'entertainer', name: 'Entertainer', wage: 550, hireCost: 120, color: 0xe0a030, desc: 'Costumed mascot who cheers up guests and queues.', icon: 'mask' },
};

// ------------------------------------------------------------------ level unlocks

/** Player level required to build each item (items not listed are available from level 1). */
export const UNLOCK_LEVEL: Record<string, number> = {
  // shops & facilities
  icecream: 2, balloons: 2, fries: 3, info: 3, pizza: 4, firstaid: 5, popcorn: 5, cottoncandy: 6,
  coffee: 7, hats: 8, atm: 9, souvenir: 12,
  // rides
  cups: 2, bumper: 3, ferris: 5, swings: 6, haunted: 8, scrambler: 9, ship: 11, obstower: 13, droptower: 16,
  // coasters
  coaster_junior: 4, coaster_flume: 7, coaster_wooden: 10, coaster_steel: 14,
  // scenery
  flowerbed_mixed: 2, planter: 2, birdbath: 3, statue_spiral: 3, tree_palm: 4, flagpole: 2, topiary: 5,
  tree_cherry: 6, statue_hero: 6, barrels: 7, pumpkins: 7, fountain: 8, gazebo: 9, statue_globe: 10,
  clocktower: 10, tiki: 11, rocket: 12, goldstatue: 6, archway: 4, crystalfountain: 12,
  // track features
  feature_loop: 14, feature_booster: 15, feature_helix: 10, feature_banked: 8, feature_steep: 10, feature_roll: 17,
  // park features
  feature_fireworks: 9,
};

/** Unlockable features that aren't buildable objects (shown on level-up and in the progress window) */
export const FEATURE_NAMES: Record<string, string> = {
  feature_banked: 'Banked turns', feature_helix: 'Helix track', feature_steep: 'Steep drops', feature_loop: 'Vertical loops',
  feature_booster: 'Launch boosters', feature_roll: 'Zero-G rolls', feature_fireworks: 'Fireworks shows',
};

// ------------------------------------------------------------------ upgrades

export interface UpgradeDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  /** price as a fraction of what the ride or shop cost to build */
  costFactor: number;
  /** minimum price */
  minCost: number;
  level: number;
}

/** One-off improvements bought from a ride's window */
export const RIDE_UPGRADES: UpgradeDef[] = [
  { id: 'fastload', name: 'Fast loading', icon: 'queue', costFactor: 0.15, minCost: 600, level: 3, desc: 'Extra platform staff. Riders board and leave twice as fast, so more people ride each hour.' },
  { id: 'comfort', name: 'Comfort seats', icon: 'heart', costFactor: 0.18, minCost: 700, level: 4, desc: 'Padded seats and softer restraints. Nausea rating −20% and riders leave happier.' },
  { id: 'queuetv', name: 'Queue entertainment', icon: 'tv', costFactor: 0.12, minCost: 500, level: 5, desc: 'Screens and music along the queue. Guests wait 60% longer before giving up.' },
  { id: 'lights', name: 'Light show', icon: 'sparkle', costFactor: 0.22, minCost: 900, level: 6, desc: 'Chasing lights and a soundtrack. Excitement +0.35.' },
  { id: 'maint', name: 'Premium parts', icon: 'wrench', costFactor: 0.2, minCost: 800, level: 7, desc: 'Better bearings and motors. Wears out 40% slower and breaks down less.' },
];

/** One-off improvements bought from a shop's window */
export const SHOP_UPGRADES: UpgradeDef[] = [
  { id: 'kitchen', name: 'Bigger counter', icon: 'bolt', costFactor: 0.6, minCost: 400, level: 3, desc: 'A second till and more staff. Serves customers 40% faster and one more at a time.' },
  { id: 'neon', name: 'Neon signage', icon: 'sparkle', costFactor: 0.45, minCost: 350, level: 5, desc: 'A bright sign guests notice from far away. Draws customers from 50% further.' },
  { id: 'combo', name: 'Combo deals', icon: 'coin', costFactor: 0.5, minCost: 450, level: 7, desc: 'Customers often add a side order. Average spend +20%.' },
];

for (const u of [...RIDE_UPGRADES, ...SHOP_UPGRADES]) {
  UNLOCK_LEVEL['upgrade_' + u.id] = u.level;
  FEATURE_NAMES['upgrade_' + u.id] = 'Upgrade: ' + u.name;
}

export function upgradeCost(u: UpgradeDef, builtValue: number): number {
  return Math.max(u.minCost, Math.round((builtValue * u.costFactor) / 50) * 50);
}

export function unlockLevel(id: string): number {
  return UNLOCK_LEVEL[id] ?? 1;
}

// ------------------------------------------------------------------ lookups

/** synthetic ride defs for coasters so ride entities can look up stats */
export const COASTER_RIDE_DEFS: RideDef[] = COASTERS.map((c) => ({
  kind: 'ride',
  rideType: 'tracked',
  id: 'coaster_' + c.id,
  name: c.name,
  group: 'coaster',
  cost: c.stationCost,
  w: 1,
  d: 1,
  capacity: c.maxCars * c.seatsPerCar,
  cycle: 60,
  excitement: 0,
  intensity: 0,
  nausea: 0,
  runningCost: c.runningCost,
  reliability: c.reliability,
  price: 3,
  height: 30,
  entrance: [0, 1],
  exit: [0, -1],
  icon: c.icon,
  desc: c.desc,
}));

export const ALL_DEFS: AnyDef[] = [...SHOPS, ...RIDES, ...SCENERY, ...COASTER_RIDE_DEFS];
export const DEF = new Map<string, AnyDef>(ALL_DEFS.map((d) => [d.id, d]));
export const COASTER = new Map(COASTERS.map((c) => [c.id, c]));
export function def(id: string): AnyDef {
  const d = DEF.get(id);
  if (!d) throw new Error('Unknown def ' + id);
  return d;
}
