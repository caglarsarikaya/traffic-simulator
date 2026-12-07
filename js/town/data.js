// Manhattan Lord: game data. All brands are fictional.

export const N = 64; // map size in tiles (the map itself is in nyc.js)
export const CAR_LEN = 0.32; // tiles

// Traffic model tuning. Distances in tiles, times in simulated seconds.
export const TRAFFIC = {
  baseArrivals: 0.28, // cars/s at each of two town gates, before appeal/road/reputation/time of day (more gates share a little more)
  accel: 2.2, // max acceleration (tiles/s²)
  minGap: 0.1, // bumper-to-bumper gap when stopped
  timeGap: 0.45, // s of headway drivers keep
  laneOffset: 0.17, // drive on the right of the centre line
  frustrationTime: 45, // s of crawling until a driver is fully fed up
  giveUpAfter: 40, // s standing still before a driver turns around and leaves
  parkingPatience: 6, // s a visitor waits for a free parking space
  entryQueueMax: 12, // cars waiting at the town limits before newcomers go elsewhere
  junctionStop: 0.62, // where cars wait before a busy junction (fraction of the tile approach)
  driveway: 0.6, // speed into a shop's car park (tiles/s)
};
export const GAME_MIN_PER_SEC = 2; // 1 simulated second = 2 game minutes → a day lasts 12 min at 1×

// Road levels: build/upgrade cost, top speed (tiles/s), how much people like driving on it.
export const ROADS = [
  null,
  { name: 'Toprak yol', cost: 15, speed: 1.1, comfort: 0.7, color: '#a77b4f' },
  { name: 'Asfalt', cost: 40, speed: 2.0, comfort: 1.0, color: '#4a4d55' },
  { name: 'Premium asfalt', cost: 120, speed: 2.8, comfort: 1.35, color: '#2f3238' },
];

// Shops: L1 = run-down, L2 = nice, L3 = flagship chain store.
// Each level: name, price per customer, parking slots, dwell (s), appeal, power (kW), cost to reach it.
const L = (name, price, slots, dwell, appeal, power, cost) => ({ name, price, slots, dwell, appeal, power, cost });

export const BUILD = {
  // The town's only building at the start: a run-down American roadside breakfast joint.
  coffee: {
    cat: 'shop', icon: '🍳', req: 0, draw: 1.2, colors: ['#8a6a4a', '#c98b5a', '#1f6f54'], sign: '#e8d5b0',
    desc: 'Yol üstünde salaş bir kahvaltıcı: yumurta, biftek ve bitmeyen filtre kahve. Yorgun yolcular buraya uğrar.',
    levels: [
      L('Steak & Eggs', 6, 2, 10, 3, 0, 0),
      L('Sunny Side Diner', 10, 3, 12, 5, 6, 350),
      L('Big Sunrise Café', 15, 5, 12, 10, 12, 2500),
    ],
  },
  diner: {
    cat: 'shop', icon: '🍽️', req: 0, draw: 1.0, colors: ['#7d6450', '#d9534f', '#c0392b'], sign: '#fff3d6',
    desc: 'Yol kenarı lokantası. Uzun mola, iyi para.',
    levels: [
      L('Paslı Lokanta', 8, 3, 25, 3, 5, 600),
      L('Retro Diner', 12, 4, 25, 6, 10, 900),
      L('Neon Diner', 18, 6, 22, 10, 16, 3000),
    ],
  },
  gas: {
    cat: 'shop', icon: '⛽', req: 1, draw: 1.5, colors: ['#6f6f6f', '#e67e22', '#d35400'], sign: '#fff',
    desc: 'Herkes yakıt alır. Kısa mola, çok müşteri.',
    levels: [
      L('Eski Benzinlik', 10, 2, 6, 2, 6, 900),
      L('Turbo Yakıt', 14, 3, 6, 3, 10, 1200),
      L('Turbo Yakıt Plus', 20, 4, 5, 5, 15, 3500),
    ],
  },
  icecream: {
    cat: 'shop', icon: '🍦', req: 2, draw: 1.0, colors: ['#b9a28a', '#f5a3c7', '#e84393'], sign: '#fff',
    desc: 'Çölde dondurma! Aileler bayılır.',
    levels: [
      L('Buz Dondurma', 7, 3, 10, 5, 6, 1500),
      L('Buz Dondurma Bar', 10, 4, 10, 8, 10, 2000),
      L('Buz Dondurma Dünyası', 14, 6, 9, 12, 14, 5000),
    ],
  },
  burger: {
    cat: 'shop', icon: '🍔', req: 2, draw: 1.3, colors: ['#8a7356', '#f1c40f', '#e74c3c'], sign: '#2c1b0e',
    desc: 'Galaksi Burger zinciri şehrine şube açar.',
    levels: [
      L('Galaksi Burger Büfe', 12, 4, 20, 6, 10, 2500),
      L('Galaksi Burger', 16, 5, 18, 10, 16, 3500),
      L('Galaksi Burger Mega', 24, 8, 16, 16, 24, 8000),
    ],
  },
  arcade: {
    cat: 'shop', icon: '🕹️', req: 3, draw: 1.0, colors: ['#5a4a6a', '#8e44ad', '#6c3483'], sign: '#00f5d4',
    desc: 'Piksel Arcade: gençleri şehre çeker.',
    levels: [
      L('Piksel Arcade', 15, 4, 40, 10, 20, 5000),
      L('Piksel Arcade Pro', 22, 6, 40, 15, 30, 6000),
      L('Piksel Dünyası', 30, 8, 38, 22, 40, 14000),
    ],
  },
  cinema: {
    cat: 'shop', icon: '🎬', req: 3, draw: 1.1, colors: ['#6b5b4b', '#2c3e50', '#1a1a2e'], sign: '#ffd700',
    desc: 'Yıldız Sinema: kırmızı halı, büyük afişler.',
    levels: [
      L('Yıldız Sinema', 25, 6, 60, 14, 30, 9000),
      L('Yıldız Sinema 3D', 35, 8, 60, 22, 45, 10000),
      L('Yıldız Megaplex', 50, 12, 55, 32, 60, 22000),
    ],
  },
  hotel: {
    cat: 'shop', icon: '🏨', req: 3, draw: 0.8, colors: ['#7a6a5a', '#2980b9', '#1b4f72'], sign: '#fff',
    desc: 'Grand Otel: geceyi burada geçirenler çok harcar.',
    levels: [
      L('Yol Motelı', 60, 6, 90, 20, 40, 16000),
      L('Grand Otel', 90, 8, 90, 30, 60, 18000),
      L('Grand Otel & Spa', 130, 12, 85, 45, 80, 35000),
    ],
  },

  // Famous restaurants: each stands at its own spot on the map (see nyc.js) and
  // is opened by paying for it. The first level's cost is the price to open.
  deli: {
    cat: 'shop', site: true, icon: '🥪', req: 0, draw: 2.0, colors: ['#8d3b2f', '#9c3d2e', '#7b2d22'], sign: '#fff3c4',
    desc: 'Houston Sokağı\'nın efsane pastırma delisi. Dev sandviçler, uzun kuyruklar.',
    levels: [L('Houston Pastırmacısı', 16, 5, 20, 10, 8, 6000), L('Houston Pastırmacısı 1888', 24, 7, 20, 16, 14, 8000), L('Efsane Deli', 34, 9, 18, 24, 20, 16000)],
  },
  bistro: {
    cat: 'shop', site: true, icon: '🥐', req: 0, draw: 1.5, colors: ['#5d6d7e', '#34495e', '#2c3e50'], sign: '#f7dc6f',
    desc: 'SoHo\'nun kırmızı tenteli Paris bistrosu.',
    levels: [L('Spring Sokağı Bistro', 22, 4, 35, 10, 10, 9000), L('Grand Bistro', 30, 6, 35, 15, 14, 9000), L('Bistro Royale', 42, 8, 32, 22, 20, 18000)],
  },
  cupcake: {
    cat: 'shop', site: true, icon: '🧁', req: 0, draw: 1.6, colors: ['#f8bbd0', '#f48fb1', '#ec407a'], sign: '#fff',
    desc: 'Bleecker Sokağı\'nın pembe pastanesi: kapıda cupcake kuyruğu.',
    levels: [L('Bleecker Pastanesi', 9, 4, 10, 8, 6, 7000), L('Bleecker Cupcake', 13, 6, 10, 12, 10, 7000), L('Cupcake Sarayı', 18, 8, 9, 18, 14, 14000)],
  },
  market: {
    cat: 'shop', site: true, icon: '🧺', req: 0, draw: 1.8, colors: ['#8d6e63', '#795548', '#5d4037'], sign: '#ffe082',
    desc: 'Eski bisküvi fabrikasından dönüşen kapalı yemek pazarı.',
    levels: [L('Chelsea Pazarı', 18, 8, 30, 14, 16, 14000), L('Chelsea Gurme Pazarı', 26, 10, 30, 20, 22, 14000), L('Chelsea Lezzet Sokağı', 36, 14, 28, 28, 30, 26000)],
  },
  halal: {
    cat: 'shop', site: true, icon: '🥙', req: 0, draw: 2.2, colors: ['#f5f5f5', '#fdd835', '#f9a825'], sign: '#c62828',
    desc: '53. Cadde köşesindeki efsane tavuk-pilav arabası. Gece yarısı bile kuyruk var.',
    levels: [L('53. Cadde Halal Arabası', 10, 6, 5, 10, 2, 8000), L('Halal Arabası & Tezgâh', 14, 8, 5, 14, 4, 6000), L('53. Cadde Halal Dükkânı', 20, 12, 5, 20, 10, 14000)],
  },
  jazz: {
    cat: 'shop', site: true, icon: '🎷', req: 0, draw: 1.6, colors: ['#4a148c', '#6a1b9a', '#311b92'], sign: '#ffd54f',
    desc: 'Harlem\'in efsane caz kulübü: canlı müzik ve soul food.',
    levels: [L('Lenox Caz Kulübü', 30, 6, 60, 16, 20, 20000), L('Lenox Caz & Soul', 42, 8, 60, 24, 30, 16000), L('Efsane Caz Sahnesi', 60, 12, 55, 34, 40, 30000)],
  },
  pizza: {
    cat: 'shop', site: true, icon: '🍕', req: 0, draw: 2.0, colors: ['#a1887f', '#8d6e63', '#6d4c41'], sign: '#ffffff',
    desc: 'Köprünün altında, kömür fırınında ince hamur pizza.',
    levels: [L('DUMBO Fırın Pizza', 18, 6, 25, 12, 10, 12000), L('DUMBO Kömür Fırını', 26, 8, 25, 18, 14, 10000), L('Efsane Brooklyn Pizza', 36, 10, 22, 26, 20, 20000)],
  },
  steakhouse: {
    cat: 'shop', site: true, icon: '🥩', req: 0, draw: 1.4, colors: ['#5d4037', '#4e342e', '#3e2723'], sign: '#ffe0b2',
    desc: 'Williamsburg\'ün yüzyıllık biftekevi: dana pirzola efsanesi.',
    levels: [L('Williamsburg Biftekevi', 45, 6, 60, 16, 16, 15000), L('Broadway Biftekevi', 60, 8, 60, 24, 22, 15000), L('Efsane Biftekevi', 85, 10, 55, 34, 30, 28000)],
  },

  // Rooftop power: installed on a shop or a home, powers only that building.
  // perTile: kW per roof tile, so a bigger roof gives more but never enough for a tower.
  roofGenerator: { cat: 'roof', icon: '🛢️', req: 0, cost: 300, perTile: 8, appeal: -0.2, name: 'Çatı jeneratörü', desc: 'Binanın çatısına kurulur, sadece o binayı besler. Ucuz ama gürültülü: etrafın arazi değeri düşer.' },
  roofSolar: { cat: 'roof', icon: '☀️', req: 0, cost: 1200, perTile: 7, appeal: 2, green: true, name: 'Çatı güneş paneli', desc: 'Binanın çatısına kurulur, sadece o binayı besler. Yeşil enerji: müşteriler ve sakinler daha çok rağbet eder.' },
  // Power lines run along the edges between tiles and feed the buildings on both sides.
  line: { cat: 'line', icon: '🔌', req: 2, cost: 10, name: 'Elektrik hattı', desc: 'Karelerin arasından geçer. Santrale bağlı hat, değdiği karelerdeki binalara elektrik verir.' },
  // Grid power: needs power lines to reach buildings.
  wind: { cat: 'power', icon: '🌬️', req: 2, cost: 2500, supply: 40, appeal: 1, name: 'Rüzgâr türbini', desc: 'Temiz enerji. Elektrik hattıyla binalara bağlanır.' },
  plant: {
    cat: 'power', icon: '🏭', req: 2, size: 2, name: 'Elektrik santrali', desc: 'Büyük binalar için. Elektrik hatlarıyla binalara bağlanır. Gürültülü ve kirli: etrafının arazi değeri düşer.',
    levels: [
      { name: 'Elektrik santrali', supply: 150, appeal: -3, cost: 10000 },
      { name: 'Büyük santral', supply: 300, appeal: -3, cost: 8000 },
      { name: 'Dev santral', supply: 600, appeal: -4, cost: 20000 },
    ],
  },
  // Stand-alone generators of older saves: they still feed the grid through power lines.
  generator: { cat: 'power', legacy: true, icon: '🛢️', req: 0, cost: 300, supply: 20, appeal: -1, name: 'Dizel jeneratör', desc: 'Eski tip jeneratör. Elektrik hattıyla binalara bağlanır.' },
  solar: { cat: 'power', legacy: true, icon: '☀️', req: 1, cost: 1200, supply: 30, appeal: 0, name: 'Güneş paneli', desc: 'Eski tip güneş paneli. Elektrik hattıyla binalara bağlanır.' },

  // Decoration
  tree: { cat: 'decor', icon: '🌳', req: 0, cost: 40, appeal: 0.5, name: 'Ağaç', desc: 'Biraz gölge, biraz yeşil.' },
  fountain: { cat: 'decor', icon: '⛲', req: 1, cost: 500, appeal: 3, name: 'Çeşme', desc: 'Meydanın süsü.' },
  park: { cat: 'decor', icon: '🌷', req: 2, cost: 1200, appeal: 6, name: 'Park', desc: 'Çimen, çiçek, bank.' },
  tower: { cat: 'decor', icon: '🏙️', req: 3, cost: 20000, appeal: 40, power: 50, name: 'Art Deco gökdelen', desc: 'Sivri tepeli, ışıklı kule: Manhattan silüetinin yıldızı.' },

  // Landmarks: each stands at its own spot on the map (see nyc.js) and is opened by paying for it.
  bull: { cat: 'landmark', site: true, unique: true, icon: '🐂', req: 0, cost: 2500, appeal: 8, name: 'Wall Street boğası', desc: 'Bronz boğa: borsanın ve bolluğun simgesi. Turistler önünde fotoğraf çektirir.' },
  arch: { cat: 'landmark', site: true, unique: true, icon: '🏛️', req: 0, cost: 5000, appeal: 12, name: 'Washington Meydanı kemeri', desc: 'Beyaz mermer zafer kemeri. Etrafı sokak müzisyenleriyle dolar.' },
  flatiron: { cat: 'landmark', site: true, unique: true, icon: '📐', req: 0, cost: 14000, appeal: 22, power: 15, name: 'Flatiron binası', desc: 'Ütü biçimli, üçgen taş kule.' },
  empire: { cat: 'landmark', site: true, unique: true, icon: '🏙️', req: 0, cost: 60000, size: 2, appeal: 70, power: 60, name: 'Empire State binası', desc: 'Art Deco kulelerin kralı. Tepesinde anten, geceleri renkli ışıklar.' },
  timessq: { cat: 'landmark', site: true, unique: true, icon: '🌃', req: 0, cost: 40000, size: 2, appeal: 60, power: 60, name: 'Times Meydanı', desc: 'Dev neon ekranlar, hiç uyumayan meydan. Elektriği bol ister.' },
  rockefeller: { cat: 'landmark', site: true, unique: true, icon: '🎄', req: 0, cost: 25000, size: 2, appeal: 40, power: 25, name: 'Rockefeller Plaza', desc: 'Buz pateni pisti ve dev Noel ağacı. Geceleri ışıl ışıl.' },
  radiocity: { cat: 'landmark', site: true, unique: true, icon: '🎭', req: 0, cost: 22000, size: 2, appeal: 35, power: 30, name: 'Radio City Müzik Salonu', desc: 'Kırmızı neon tabelalı dev Art Deco konser salonu.' },
  grandcentral: { cat: 'landmark', site: true, unique: true, icon: '🚉', req: 0, cost: 18000, size: 2, appeal: 28, power: 20, name: 'Grand Central Garı', desc: 'Kemerli pencereler, ünlü saat: şehrin büyük garı.' },
  museum: { cat: 'landmark', site: true, unique: true, icon: '🦕', req: 0, cost: 30000, size: 2, appeal: 35, power: 20, name: 'Doğa Tarihi Müzesi', desc: 'Dinozor iskeletleri ve gezegenler. Okul gezilerinin vazgeçilmezi.' },
  met: { cat: 'landmark', site: true, unique: true, icon: '🖼️', req: 0, cost: 35000, size: 2, appeal: 40, power: 20, name: 'Büyük Sanat Müzesi', desc: 'Beşinci Cadde\'de sütunlu dev sanat müzesi.' },
  globe: { cat: 'landmark', site: true, unique: true, icon: '🌐', req: 0, cost: 20000, appeal: 25, name: 'Dünya Küresi', desc: 'Queens\'teki dev çelik küre: bir dünya fuarı hatırası.' },
  statue: { cat: 'landmark', site: true, unique: true, icon: '🗽', req: 0, cost: 30000, appeal: 50, name: 'Özgürlük Heykeli', desc: 'Limana gelenleri karşılayan meşale. Turist vapurları buraya akın eder.' },

  // Housing: people live here and walk to the shops around them to spend money.
  // floors: drawn height · size: tiles per side · cap: residents when full · power: kW needed.
  home1: { cat: 'home', icon: '🏠', req: 0, cost: 400, floors: 1, cap: 4, power: 2, appeal: 0.5, style: 'wood', colors: ['#c9a27a', '#5d4037'], name: 'Ahşap ev', desc: 'Yerleşimcilerin tek katlı ahşap evi. Birkaç kişi yaşar.' },
  home5: { cat: 'home', icon: '🏘️', req: 1, cost: 2000, floors: 5, cap: 30, power: 8, appeal: 1.5, style: 'brownstone', colors: ['#8d5a44', '#4e342e'], name: 'Brownstone apartman', desc: 'Kahverengi taştan, merdivenli, çatısında su tankı olan klasik New York evi.' },
  home10: { cat: 'home', icon: '🏢', req: 2, cost: 6000, floors: 10, size: 2, cap: 80, power: 20, appeal: 3, style: 'brick', colors: ['#a5523a', '#5d4037'], name: 'Tuğla apartman', desc: '10 katlı, yangın merdivenli tuğla blok. Göçmen aileler burada yaşar.' },
  home20: { cat: 'home', icon: '🏬', req: 3, cost: 15000, floors: 20, size: 2, cap: 200, power: 60, appeal: 6, style: 'deco', colors: ['#d8cfbf', '#6d6152'], name: 'Art Deco rezidans', desc: '20 katlı, kademeli taş kule. Caz çağının zarafeti.' },
  home50: { cat: 'home', icon: '🌆', req: 3, cost: 45000, floors: 50, size: 3, cap: 600, power: 160, appeal: 15, style: 'glass', colors: ['#7fa7c4', '#263238'], name: 'Cam gökdelen', desc: '50 katlı cam kule. Binlerce ışıklı pencere: günümüz Manhattan\'ı.' },

  // Abandoned building on the starting map
  ruin: { cat: 'ruin', icon: '🏚️', appeal: -0.2, name: 'Terk edilmiş dükkân', desc: 'Tozlu, paslı, camları kırık. Restore edilirse yeniden açılır.' },
};

// Residents of housing: how often they go out, how far they walk, what they like.
export const RESIDENTS = {
  tripsPerDay: 2, // shop visits per resident per day, spread over the open hours
  openFrom: 8, // hours when residents go out
  openTo: 22,
  walk: 8, // tiles (Manhattan) a resident walks to a shop
  fun: { arcade: 2, cinema: 2 }, // amusement draws residents more; others ×1
  skip: ['hotel'], // residents don't visit these
  moveIn: 0.01, // fraction of the gap to the target filled per second
  unpowered: 0.3, // housing without any power fills only this far
};

// Land value 0..1 per tile, from what is nearby. Green pays the most, red the least.
// Each source: [value change at the building, radius in tiles]; it fades to 0 at the radius.
export const LAND = {
  base: 0.5,
  shop: [0.08, 6], // a shop to walk to
  fun: [0.12, 7], // arcade, cinema
  decor: { tree: [0.05, 2], fountain: [0.12, 4], park: [0.2, 5], tower: [0.2, 6] },
  landmark: { bull: [0.2, 5], arch: [0.25, 6], statue: [0.1, 3], grandcentral: [0.3, 7], flatiron: [0.3, 7], rockefeller: [0.4, 8], timessq: [0.45, 9], empire: [0.45, 9], radiocity: [0.35, 7], museum: [0.35, 7], met: [0.4, 8], globe: [0.3, 7] },
  park: [0.06, 4], // per Central Park tile: everything around the park gets valuable
  roofSolar: [0.04, 2],
  roofGenerator: [-0.06, 1.5],
  power: { plant: [-0.45, 6], generator: [-0.15, 3], wind: [-0.03, 2], solar: [0, 0] },
  sea: [0.15, 3], // water view: bonus on the first rows of the shore
  mainRoad: -0.05, // traffic noise next to the main road
  noRoad: -0.15, // no road within 2 tiles
  green: 0.62, // at or above: green
  yellow: 0.4, // at or above: yellow, below: red
};
/** How land value changes earnings: shop prices and what residents spend. */
export const landPay = (v) => 0.6 + 0.8 * v; // 0.6 (red) .. 1.4 (green)

export const RESTORE_DISCOUNT = 0.6; // restoring a ruin costs 60% of building new
export const BULLDOZE_COST = 20;

export const TOWN_LEVELS = [
  {
    name: 'Yeni Amsterdam', year: '1625', icon: '⛵', fame: 0,
    story: 'Hollandalı göçmenler Manhattan adasının güney ucuna ayak bastı. Bir patika, birkaç ahşap kulübe ve yolcuların uğradığı salaş bir han: Steak & Eggs. Adanın efendisi olma yolculuğun burada başlıyor.',
  },
  {
    name: 'Liman Kasabası', year: '1790', icon: '⚓', fame: 15,
    story: 'Limana gemiler yanaşıyor, Broadway boyunca dükkânlar açılıyor. Kahverengi taştan evler sıralanıyor; New York artık genç bir ülkenin en kalabalık kasabası.',
  },
  {
    name: 'Sanayi Şehri', year: '1880', icon: '🏭', fame: 50,
    story: 'Buharlı makineler, gaz lambaları ve elektrik! Göçmenler Ellis Adası\'ndan akın ediyor, tuğla apartmanlar yükseliyor. Şehir elektrik santrallerine ve hatlara ihtiyaç duyuyor.',
  },
  {
    name: 'Gökdelenler Çağı', year: '1930', icon: '🏙️', fame: 130,
    story: 'Caz, neon ve Art Deco. Kuleler birbiriyle yarışarak göğe uzanıyor, sokaklar sarı taksilerle doluyor. Manhattan silüeti doğuyor.',
  },
  {
    name: 'Manhattan', year: 'Günümüz', icon: '🗽', fame: 300,
    story: 'Bir patikadan dünyanın kalbine! Cam kuleler, ışıl ışıl caddeler, hiç uyumayan şehir. Artık sen Manhattan Lord\'sun.',
  },
];

// Guided goals, like a campaign. check(w) → true when done.
export const QUESTS = [
  { text: 'İlk müşterini ağırla', reward: 50, check: (w) => w.stats.customers >= 1 },
  { text: 'Kahvaltıcına 15 müşteri getir', reward: 100, check: (w) => w.typeCustomers('coffee') >= 15 },
  { text: 'Bir binanın çatısına jeneratör ya da güneş paneli kur', reward: 100, check: (w) => [...w.buildings.values()].some((b) => b.roof) },
  { text: 'Kahvaltıcını Seviye 2 yap', reward: 200, check: (w) => w.maxLevel('coffee') >= 2 },
  { text: 'Ana yolun 10 karesini asfalta yükselt', reward: 200, check: (w) => w.mainTiles(2) >= 10 },
  { text: 'Yeni bir dükkân aç', reward: 250, check: (w) => w.shopCount() >= 2 },
  { text: 'Yeni bir mahalle satın al: Tribeca ya da Chinatown', reward: 400, check: (w) => w.hoodsOwned() >= 2 },
  { text: '"Liman Kasabası" çağına geç (1790)', reward: 300, check: (w) => w.level >= 1 },
  { text: 'Wall Street boğasını aç', reward: 500, check: (w) => w.count('bull') >= 1 },
  { text: 'Bir ünlü restoranı aç (örneğin Houston Pastırmacısı)', reward: 1000, check: (w) => [...w.buildings.values()].some((b) => b.def.site && b.cat === 'shop') },
  { text: '"Sanayi Şehri" çağına geç (1880)', reward: 800, check: (w) => w.level >= 2 },
  { text: 'Bir köprü aç', reward: 2000, check: (w) => w.bridgesOwned() >= 1 },
  { text: '"Gökdelenler Çağı"na geç (1930)', reward: 3000, check: (w) => w.level >= 3 },
  { text: 'Times Meydanı\'nı aç', reward: 5000, check: (w) => w.count('timessq') >= 1 },
  { text: 'Günümüz Manhattan\'ına ulaş: Manhattan Lord ol!', reward: 10000, check: (w) => w.level >= 4 },
];

export const START = {
  money: 500,
  rep: 60,
  coffee: [24, 48], // the only building (Financial District, by the first cross street) at the start: everything else the player builds
};
