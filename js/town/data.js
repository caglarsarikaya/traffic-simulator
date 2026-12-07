// Ghost Town: game data. All brands are fictional.

export const N = 30; // map size in tiles
export const HY = 15; // row of the main road (highway)
export const CAR_LEN = 0.32; // tiles

// Traffic model tuning. Distances in tiles, times in simulated seconds.
export const TRAFFIC = {
  baseArrivals: 0.28, // cars/s at each end of the main road, before appeal/road/reputation/time of day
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
  coffee: {
    cat: 'shop', icon: '☕', req: 0, draw: 1.2, colors: ['#8a6a4a', '#c98b5a', '#1f6f54'], sign: '#e8d5b0',
    desc: 'Kasabanın kalbi. Yorgun yolcular buraya uğrar.',
    levels: [
      L('Tozlu Kahve', 6, 2, 10, 3, 0, 0),
      L('Kasaba Kahvecisi', 10, 3, 12, 5, 6, 350),
      L('Grand Brew Coffee', 15, 5, 12, 10, 12, 2500),
    ],
  },
  diner: {
    cat: 'shop', icon: '🍳', req: 0, draw: 1.0, colors: ['#7d6450', '#d9534f', '#c0392b'], sign: '#fff3d6',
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
    desc: 'Galaksi Burger zinciri kasabana şube açar.',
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

  // Power plants
  generator: { cat: 'power', icon: '🛢️', req: 0, cost: 300, supply: 20, appeal: -1, name: 'Dizel jeneratör', desc: 'Ucuz ama gürültülü ve kokulu.' },
  solar: { cat: 'power', icon: '☀️', req: 1, cost: 1200, supply: 30, appeal: 0, name: 'Güneş paneli', desc: 'Temiz enerji. Çölde güneş bol.' },
  wind: { cat: 'power', icon: '🌬️', req: 2, cost: 2500, supply: 60, appeal: 1, name: 'Rüzgâr türbini', desc: 'Temiz enerji, manzaraya da yakışır.' },
  plant: { cat: 'power', icon: '🏭', req: 3, cost: 8000, supply: 250, appeal: -3, name: 'Elektrik santrali', desc: 'Bütün şehre yeter ama kirletir.' },

  // Decoration
  tree: { cat: 'decor', icon: '🌳', req: 0, cost: 40, appeal: 0.5, name: 'Ağaç', desc: 'Biraz gölge, biraz yeşil.' },
  fountain: { cat: 'decor', icon: '⛲', req: 1, cost: 500, appeal: 3, name: 'Çeşme', desc: 'Meydanın süsü.' },
  park: { cat: 'decor', icon: '🌷', req: 2, cost: 1200, appeal: 6, name: 'Park', desc: 'Çimen, çiçek, bank.' },
  statue: { cat: 'decor', icon: '🗽', req: 3, cost: 3000, appeal: 12, name: 'Özgürlük heykeli', desc: 'Kasabanın simgesi.' },
  tower: { cat: 'decor', icon: '🏙️', req: 3, cost: 20000, appeal: 40, power: 50, name: 'Gökdelen', desc: 'Şehrin silüeti. Metropole giden yol.' },

  // Abandoned building on the starting map
  ruin: { cat: 'ruin', icon: '🏚️', appeal: -0.2, name: 'Terk edilmiş dükkân', desc: 'Tozlu, paslı, camları kırık. Restore edilirse yeniden açılır.' },
};

export const RESTORE_DISCOUNT = 0.6; // restoring a ruin costs 60% of building new
export const BULLDOZE_COST = 20;

export const TOWN_LEVELS = [
  { name: 'Hayalet Kasaba', fame: 0 },
  { name: 'Canlanan Köy', fame: 15 },
  { name: 'Kasaba', fame: 50 },
  { name: 'Şehir', fame: 130 },
  { name: 'Metropol', fame: 300 },
];

// Guided goals, like a campaign. check(w) → true when done.
export const QUESTS = [
  { text: 'İlk müşterini ağırla', reward: 50, check: (w) => w.stats.customers >= 1 },
  { text: 'Kahve dükkânına 15 müşteri getir', reward: 100, check: (w) => w.typeCustomers('coffee') >= 15 },
  { text: 'Bir dizel jeneratör kur', reward: 100, check: (w) => w.count('generator') >= 1 },
  { text: 'Kahve dükkânını Seviye 2 yap', reward: 200, check: (w) => w.maxLevel('coffee') >= 2 },
  { text: 'Ana yolun 10 karesini asfalta yükselt', reward: 200, check: (w) => w.highwayTiles(2) >= 10 },
  { text: 'Terk edilmiş bir dükkânı restore et', reward: 250, check: (w) => w.stats.restored >= 1 },
  { text: '"Canlanan Köy" seviyesine ulaş', reward: 300, check: (w) => w.level >= 1 },
  { text: 'Ana yolun tamamını asfalt yap', reward: 400, check: (w) => w.highwayTiles(2) >= N },
  { text: 'Yan yol aç ve üstüne bir dükkân kur', reward: 500, check: (w) => w.sideStreetShops() >= 1 },
  { text: '"Kasaba" seviyesine ulaş', reward: 800, check: (w) => w.level >= 2 },
  { text: 'Kahve dükkânını Grand Brew Coffee yap (Sv. 3)', reward: 1000, check: (w) => w.maxLevel('coffee') >= 3 },
  { text: 'Ana yolun tamamını premium asfalt yap', reward: 1500, check: (w) => w.highwayTiles(3) >= N },
  { text: '"Şehir" seviyesine ulaş', reward: 3000, check: (w) => w.level >= 3 },
  { text: 'Bir gökdelen dik', reward: 5000, check: (w) => w.count('tower') >= 1 },
  { text: '"Metropol" ol: kasaban artık New York gibi!', reward: 10000, check: (w) => w.level >= 4 },
];

export const START = {
  money: 500,
  rep: 60,
  coffee: [13, 14],
  ruins: [[6, 14], [9, 16], [17, 14], [20, 16], [23, 14], [16, 16], [4, 16], [26, 16]],
};
