# ThemeSim — design and "done" checklist

ThemeSim is an original theme park management sim that runs in the browser. You
shape the land, lay out paths, build rides and design your own roller coasters
piece by piece. You then keep thousands of simulated guests happy while the park
stays profitable.

Everything is generated in code. Models, textures, sky, water and sound are all
procedural, and there are no external art or audio files.

## Tech

- three.js (WebGL2), TypeScript, Vite. The build produces one self-contained
  `dist/index.html`.
- Physically based materials, procedurally generated textures and normal maps,
  ACES tone mapping and soft shadows.
- Post-processing: ambient occlusion, bloom and anti-aliasing.
- The simulation runs at a fixed time step, independent of the frame rate.

## Done checklist

### Graphics and engine
- [ ] Presets: Very Low, Low, Medium, High and Ultra.
- [ ] Individual settings:
  - render scale
  - shadow quality (off / 1024 / 2048 / 4096)
  - ambient occlusion
  - bloom
  - anti-aliasing
  - grass detail
  - tree detail (Ultra / High / Medium / Low / Off). Lower levels use simpler
    tree models closer to the camera and fewer countryside trees. Low removes
    countryside trees entirely, and Off hides all trees.
  - water reflections
  - draw distance
  - guest detail
  - FPS counter
- [ ] Settings persist between sessions.
- [ ] Physical sky with a sun that moves through a full day/night cycle.
- [ ] At night, lamps, ride lights and signs glow (with bloom).
- [ ] Clouds; weather that changes the light (sunny, cloudy, overcast, rain,
      thunderstorm with lightning); rain particles and wet-looking ground.
- [ ] Animated water shader with waves, reflections, shoreline foam and depth
      tint.
- [ ] Textured terrain: grass, dirt, sand and rock blend automatically by slope
      and height. Animated grass blades sway in the wind.
- [ ] Detailed trees with real branches and leaf clusters (several species).
      Leaves move in the wind and change color with the seasons.
- [ ] Countryside outside the park boundary so the world doesn't end at a
      cliff.

### Camera and controls
- [ ] Strategy camera:
  - pan with WASD, arrows, right-drag or the screen edge
  - rotate with Q/E or middle-drag
  - zoom with the scroll wheel
  - smooth damping
- [ ] Ride-along first-person camera on any coaster or ride.
- [ ] Follow camera for any guest or staff member.
- [ ] Hotkeys: build menus, rotate (R), cancel (Esc), pause (Space), speeds
      (1–4), and toggle UI (F1).

### Land
- [ ] Map of 128 × 128 tiles. Terrain heights are set at tile corners, so slopes
      are possible.
- [ ] Terrain tools: raise, lower, level, smooth. Brush sizes 1–7.
- [ ] Water appears automatically wherever land is lowered below water level.
- [ ] Land ownership: land outside the park is for sale. Buying it expands the
      park, and the boundary fence updates.
- [ ] Building on uneven ground levels it automatically, at a cost.

### Paths
- [ ] Footpaths in several surfaces: concrete, brick, cobblestone, boardwalk and
      asphalt.
- [ ] Queue lines with railings.
- [ ] Paths can climb slopes and can be raised into bridges with supports.
- [ ] Edges and curbs connect automatically to neighboring paths.
- [ ] Path furniture: benches, litter bins, lamps (they light up at night) and
      signposts.
- [ ] Drag to build path lines.
- [ ] Bulldozer and demolish tools, with partial refunds.

### Rides
- [ ] At least 10 flat rides. Each has a detailed model, a real operating cycle
      (load → run → unload) with animated machinery and seated riders, and night
      lighting. Planned rides:
  - carousel
  - Ferris wheel
  - swing ride
  - drop tower
  - pendulum ship
  - spinning cups
  - bumper cars
  - haunted house
  - observation tower
  - scrambler
- [ ] Ride window:
  - status (open / closed / testing / broken)
  - ticket price
  - excitement, intensity and nausea ratings
  - queue length and wait time
  - riders per hour and total riders
  - income and profit
  - reliability and downtime
  - inspection interval
  - colors
  - demolish
- [ ] Rides break down depending on reliability. Mechanics walk over and repair
      them.

### Roller coaster designer
- [ ] At least 3 coaster styles: Steel Looper, Wooden and Junior. Each has its
      own track, supports, trains and allowed pieces.
- [ ] Track pieces:
  - station
  - straights
  - gentle and steep slopes, plus the transitions between them
  - small, medium and large turns
  - banked turns
  - sloped turns (helix)
  - bank transitions
  - vertical loop
  - chain lift
  - brakes
  - block brakes
  - booster
- [ ] Smooth spline track geometry: rails, spine, ties, catwalks on lift hills,
      and supports that reach the ground automatically.
- [ ] Ghost preview, collision and validity checks, undo and delete of the last
      piece, and auto-complete when the circuit closes.
- [ ] Real train physics: gravity, friction, drag, chain lifts, brakes,
      boosters. Trains can roll back if a hill is too high.
- [ ] Test runs measure speed, G-forces, airtime, drops and inversions.
- [ ] Ratings: excitement, intensity and nausea, calculated from the measured
      ride.
- [ ] Graphs of speed, height, vertical G and lateral G over the ride.
- [ ] Multiple trains per coaster, a set number of cars per train, and custom
      colors for track, supports and trains.
- [ ] Riders visibly sit in the cars.
- [ ] Guests use the entrance and exit you place next to the station.

### Shops and facilities
- [ ] At least 12 stalls with detailed models and signage:
  - burgers
  - pizza
  - hot dogs
  - fries
  - ice cream
  - cotton candy
  - drinks
  - coffee
  - balloons
  - hats
  - umbrellas & maps
  - restrooms
  - first aid
  - ATM
- [ ] Item prices are adjustable. Sales depend on weather and temperature
      (drinks and ice cream sell better in heat, umbrellas in rain).
- [ ] Guests visibly carry what they bought: balloons, hats, umbrellas (open
      when it rains), food and drinks. Empty wrappers become litter.

### Guests
- [ ] Up to about 3000 simulated guests, animated and rendered efficiently.
- [ ] Each guest has:
  - money
  - hunger
  - thirst
  - bladder
  - energy
  - nausea
  - happiness
  - preferred ride intensity
  - nausea tolerance
  - a name
  - a thought log
- [ ] Guests decide where to go based on what's around them, queue lengths,
      prices, their preferences and the weather. They wander, queue, ride, buy,
      eat, sit and use restrooms, and they leave when tired, broke or unhappy.
- [ ] Guests drop litter, and nauseous guests get sick. Unhappy guests
      vandalize benches and lamps.
- [ ] Guest window: needs bars, thoughts, inventory, activity and a follow
      camera.
- [ ] Guest list with sorting and filtering.
- [ ] Thought summary for the whole park (for example, "42 guests think the
      Burger Grill is too expensive").

### Staff
- [ ] Handymen sweep paths, empty bins and water gardens.
- [ ] Mechanics inspect and repair rides.
- [ ] Security guards reduce vandalism.
- [ ] Entertainers in mascot costumes cheer up guests and make queues feel
      shorter.
- [ ] Hire and fire, wages, and optional patrol areas.

### Economy and management
- [ ] Money, loans (take out and repay, with monthly interest), and either an
      entrance fee or per-ride pricing.
- [ ] Monthly income and expense breakdown by category, history charts, park
      value and company value.
- [ ] Marketing campaigns: free-entry vouchers, park advertising and ride
      promotion.
- [ ] Park rating from 0 to 1000, based on happiness, variety, cleanliness,
      crowding and breakdowns.
- [ ] Calendar with months and seasons. Temperature and weather vary by season.
- [ ] Awards, and a news and notification feed with click-to-locate.

### Scenery
- [ ] Trees (oak, pine, birch, palm, maple, cherry blossom, cypress), bushes,
      hedges, flower beds, rocks, fences, walls, fountains with water jets,
      statues, planters and flags.
- [ ] Scenery near rides raises their excitement rating.

### Progression (mobile-tycoon style)
- [ ] Player XP and levels (1–30). You earn XP from building, guest
      happiness, ride income, quests and milestones.
- [ ] New rides, stalls, scenery, coaster styles and features unlock as you
      level up. This replaces research.
- [ ] Level-up celebration screen that shows what was unlocked.
- [ ] Story campaign in chapters. You inherit a run-down family park, and
      recurring characters (a mentor, the staff and a rival tycoon) speak in
      dialog scenes with drawn portraits.
- [ ] Main story quests that drive each chapter, side quests, and daily tasks.
      A quest log tracks progress.
- [ ] Rewards: cash, XP and Golden Tickets, a premium currency earned only in
      game. Tickets buy exclusive decorations and boosts.
- [ ] Achievements with a trophy screen.
- [ ] Park star rating (1–5 stars) alongside the 0–1000 park rating.
- [ ] Bright, chunky, playful UI in the style of mobile tycoon games, with
      large touch-friendly buttons. Touch controls for the camera: drag to
      pan, pinch to zoom, two-finger twist to rotate.

### Game modes
- [ ] Main menu with a live animated park in the background.
- [ ] Story mode: the main campaign described above.
- [ ] Sandbox mode: choose map style and seed, plus optional unlimited money
      and everything unlocked.
- [ ] At least 5 scenarios on different generated maps (meadow, lake, canyon,
      rainy forest, island). Each has objectives and a deadline, with
      win/lose screens.
- [ ] Short tutorial hints for first-time players.

### Persistence
- [ ] Several save slots in IndexedDB, plus autosave.
- [ ] Export and import a save as a file.

### Audio (synthesized)
- [ ] Ambient sound: crowd murmur that scales with nearby guests, birds by day,
      crickets at night, rain and thunder.
- [ ] Ride sound: chain-lift clacking and track roar that follow the camera's
      position, plus carousel band-organ music.
- [ ] UI and build sounds, the cash-register sound, and notification chimes.
- [ ] Volume sliders for master, music, effects and ambience.

### Quality bar
- [ ] No console errors in normal play.
- [ ] Holds 60 fps on High with 1000 or more guests on a mid-range desktop GPU.
- [ ] Every window and tool has tooltips and keyboard shortcuts where it makes
      sense.
- [ ] Verified by automated sim tests (pathfinding, coaster physics, ratings,
      save round-trip) and by screenshot playtests in a headless browser.
