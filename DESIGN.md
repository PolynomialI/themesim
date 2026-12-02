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
- [x] Presets: Very Low, Low, Medium, High and Ultra.
- [x] Individual settings:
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
- [x] Settings persist between sessions.
- [x] Physical sky with a sun that moves through a full day/night cycle.
- [x] At night, lamps, ride lights and signs glow (with bloom).
- [x] Drifting cloud shadows on partly cloudy days.
- [x] Clouds; weather that changes the light (sunny, cloudy, overcast, rain,
      thunderstorm with lightning); rain particles and wet-looking ground.
- [x] Animated water shader with waves, reflections, shoreline foam and depth
      tint.
- [x] Textured terrain: grass, dirt, sand and rock blend automatically by slope
      and height. Animated grass blades sway in the wind on all grassy ground in
      view: world-fixed rings around the camera thin out with distance, and each
      blade takes the ground's own colour, light and shadow, so there is no edge.
- [x] Detailed trees with real branches and leaf clusters (several species).
      Leaves move in the wind and change color with the seasons.
- [x] Countryside outside the park boundary so the world doesn't end at a
      cliff.

### Camera and controls
- [x] Strategy camera:
  - pan with WASD, arrows, right-drag or the screen edge
  - rotate with Q/E or middle-drag
  - zoom with the scroll wheel
  - smooth damping
- [x] Ride-along first-person camera on any coaster or ride.
- [x] Follow camera for any guest or staff member.
- [x] Hotkeys: build menus, rotate (R), cancel (Esc), pause (Space), speeds
      (1–4), and toggle UI (F1).
- [x] Photo mode (K): hidden interface, orbit camera, depth of field, seven
      colour filters, freeze time, hide guests, and save the picture as a PNG.
- [x] Interface size from 80% to 130% (Settings, or Ctrl +/−).

### Land
- [x] Map of 128 × 128 tiles. Terrain heights are set at tile corners, so slopes
      are possible.
- [x] Terrain tools: raise, lower, level, smooth. Brush sizes 1–7.
- [x] Water appears automatically wherever land is lowered below water level.
- [x] Land ownership: land outside the park is for sale. Buying it expands the
      park, and the boundary fence updates.
- [x] Building on uneven ground levels it automatically, at a cost.

### Paths
- [x] Footpaths in several surfaces: concrete, brick, cobblestone, boardwalk and
      asphalt.
- [x] Queue lines with railings.
- [x] Paths can climb slopes and can be raised into bridges with supports.
- [x] Edges and curbs connect automatically to neighboring paths.
- [x] Path furniture: benches, litter bins, lamps (they light up at night) and
      signposts.
- [x] Drag to build path lines.
- [x] Bulldozer and demolish tools, with partial refunds.

### Rides
- [x] At least 10 flat rides. Each has a detailed model, a real operating cycle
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
- [x] Ride window:
  - status (open / closed / testing / broken)
  - ticket price
  - excitement, intensity and nausea ratings
  - queue length and wait time
  - riders per hour and total riders
  - income and profit
  - reliability and downtime
  - inspection interval
  - colors for every ride: three labelled paint slots per flat ride (for
    example canopy, trim and horses on the carousel), the original scheme or a
    mixed vehicle palette, and eight preset schemes. The entrance follows the
    main color.
  - upgrades
  - demolish
- [x] Rides break down depending on reliability. Mechanics walk over and repair
      them.
- [x] One-off ride upgrades, unlocked by level: fast loading, comfort seats,
      queue entertainment, light show and premium parts. Each has a real effect
      in the simulation (boarding speed, nausea, queue patience, excitement,
      wear).
- [x] Thunderstorms pause tall rides and coasters until the lightning passes,
      then reopen them, with news items for both.

### Roller coaster designer
- [x] At least 3 coaster styles: Steel Looper, Wooden and Junior. Each has its
      own track, supports, trains and allowed pieces.
- [x] Log flume (from level 7), built in the same designer: a wooden trough on
      timber trestles with flowing water and log boats. The current carries
      boats along level channel, water drag slows them after a drop, and
      splashdowns throw spray, play a sound and raise excitement. Riders get
      soaked: happier in hot weather, unhappy in the cold.
- [x] Track pieces:
  - station
  - straights
  - gentle and steep slopes, plus the transitions between them
  - small, medium and large turns
  - banked turns
  - sloped turns (helix)
  - bank transitions
  - vertical loop
  - zero-G roll (a heartline roll over a small hump)
  - chain lift
  - brakes
  - block brakes
  - booster
- [x] Smooth spline track geometry: rails, spine, ties, catwalks on lift hills,
      and supports that reach the ground automatically.
- [x] Ghost preview, collision and validity checks, undo and delete of the last
      piece, and auto-complete when the circuit closes.
- [x] Auto-complete button: plans a route back to the station using the same
      rules as manual building, avoids turns taken too fast, and adds a brake run
      before the turns home. If no route exists, it explains what's blocking it.
- [x] Real train physics: gravity, friction, drag, chain lifts, brakes,
      boosters. Trains can roll back if a hill is too high.
- [x] Test runs measure speed, G-forces (at the riders' heart), airtime, drops
      and inversions. Banked turns lean into the turn and reduce lateral G.
- [x] Ratings: excitement, intensity and nausea, calculated from the measured
      ride.
- [x] Graphs of speed, height, vertical G and lateral G over the ride.
- [x] Multiple trains per coaster with block safety (trains hold behind each
      other and never overlap), a set number of cars per train, and custom
      colors for track, supports and trains.
- [x] Riders visibly sit in the cars.
- [x] Guests use the entrance and exit you place next to the station.

### Shops and facilities
- [x] At least 12 stalls with detailed models and signage:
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
- [x] Shop upgrades: bigger counter, neon signage and combo deals.
- [x] Item prices are adjustable. Sales depend on weather and temperature
      (drinks and ice cream sell better in heat, umbrellas in rain).
- [x] Guests visibly carry what they bought: balloons, hats, umbrellas (open
      when it rains), food and drinks. Empty wrappers become litter.

### Guests
- [x] Up to about 3000 simulated guests, animated and rendered efficiently,
      with six hairstyles and varied clothing, skin and hair colors. New
      thoughts pop up over nearby guests' heads as icon bubbles.
- [x] Each guest has:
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
- [x] Guests decide where to go based on what's around them, queue lengths,
      prices, their preferences and the weather. They wander, queue, ride, buy,
      eat, sit and use restrooms, and they leave when tired, broke or unhappy.
- [x] Guests drop litter, and nauseous guests get sick. Unhappy guests
      vandalize benches and lamps.
- [x] Guest window: needs bars, thoughts, inventory, activity and a follow
      camera.
- [x] Guest list with sorting and filtering.
- [x] Thought summary for the whole park (for example, "42 guests think the
      Burger Grill is too expensive").

### Staff
- [x] Handymen sweep paths, empty bins and water gardens.
- [x] Mechanics inspect and repair rides.
- [x] Security guards reduce vandalism.
- [x] Entertainers in mascot costumes cheer up guests and make queues feel
      shorter.
- [x] Hire and fire, wages, and optional patrol areas.

### Economy and management
- [x] Money, loans (take out and repay, with monthly interest), and either an
      entrance fee or per-ride pricing.
- [x] Monthly income and expense breakdown by category, history charts, park
      value and company value.
- [x] Marketing campaigns: free-entry vouchers, park advertising and ride
      promotion.
- [x] Fireworks shows (from level 9): booked from the Park window, launched at
      nightfall with choreographed shells, flash lighting and sound. Guests
      cheer up and word of mouth brings more visitors the next day. Rain
      postpones a show.
- [x] Park rating from 0 to 1000, based on happiness, variety, cleanliness,
      crowding and breakdowns.
- [x] Calendar with months and seasons. Temperature and weather vary by season.
- [x] Map overlays draped over land and paths: crowding, happiness, litter,
      reach (walking distance to the nearest ride or shop) and beauty, with
      legends. A clickable minimap shows paths, rides, guests and the camera's
      view (N toggles the map, O cycles overlays).
- [x] Awards, and a news and notification feed with click-to-locate.

### Scenery
- [x] Trees (oak, pine, birch, palm, maple, cherry blossom, cypress), bushes,
      hedges, flower beds, rocks, fences, walls, fountains with water jets,
      statues, planters and flags.
- [x] Scenery near rides raises their excitement rating.

### Progression (mobile-tycoon style)
- [x] Player XP and levels (1–30). You earn XP from building, guest
      happiness, ride income, quests and milestones.
- [x] New rides, stalls, scenery, coaster styles and features unlock as you
      level up. This replaces research.
- [x] Level-up celebration screen that shows what was unlocked.
- [x] Story campaign in chapters. You inherit a run-down family park, and
      recurring characters (a mentor, the staff and a rival tycoon) speak in
      dialog scenes with drawn portraits.
- [x] Main story quests that drive each chapter, side quests, and daily tasks.
      A quest log tracks progress.
- [x] Rewards: cash, XP and Golden Tickets, a premium currency earned only in
      game. Tickets buy exclusive decorations and boosts.
- [x] Achievements with a trophy screen.
- [x] Park star rating (1–5 stars) alongside the 0–1000 park rating.
- [x] Chunky, playful UI in the style of mobile tycoon games on dark glass
      panels, with large text and icons, compact layouts and touch-friendly
      buttons. Story pop-ups wait while you're dragging or building. Touch controls for the camera: drag to
      pan, pinch to zoom, two-finger twist to rotate.

### Game modes
- [x] Main menu with a live animated park in the background.
- [x] Story mode: the main campaign described above.
- [x] Sandbox mode: choose map style and seed, plus optional unlimited money
      and everything unlocked.
- [x] At least 5 scenarios on different generated maps (meadow, lake, canyon,
      rainy forest, island). Each has objectives and a deadline, with
      win/lose screens.
- [x] Short tutorial hints for first-time players.

### Persistence
- [x] Several save slots in IndexedDB, plus autosave (on start, every 30
      seconds, monthly, on quit, and when the page is hidden or closed).
- [x] Reopening the game goes straight back into the park that was open.
- [x] Export and import a save as a file.

### Audio (synthesized)
- [x] Ambient sound: crowd murmur that scales with nearby guests, birds by day,
      crickets at night, rain and thunder.
- [x] Ride sound: chain-lift clacking and track roar that follow the camera's
      position, plus carousel band-organ music.
- [x] UI and build sounds, the cash-register sound, and notification chimes.
- [x] Volume sliders for master, music, effects and ambience.

### Quality bar
- [x] No console errors in normal play.
- [ ] Holds 60 fps on High with 1000 or more guests on a mid-range desktop GPU.
      Not measured: the build environment has no GPU. A High-preset frame of the
      demo park costs about 1,380 draw calls and 1.4M triangles. Static
      scenery, shops and ride gates are merged per area, trees and guests
      outside the view are skipped, and Medium/Low redraw shadow maps every
      2nd/3rd frame. First launch picks Medium on integrated GPUs and Low
      on phones.
- [x] Every window and tool has tooltips and keyboard shortcuts where it makes
      sense.
- [x] Verified by automated sim tests (pathfinding, coaster physics, ratings,
      multi-train spacing, zero-G roll, banking, auto-complete, upgrades, storms,
      fireworks, save round-trip) and by screenshot playtests in a headless
      browser.
