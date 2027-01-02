// flip.js — 翻轉預言核心（純邏輯，無 DOM，可在 Node 測試）
// 效果：螢幕以手寫風字形顯示英文單字，手機轉 180° 後，字形翻成一串數字。
// 對照表照 Cryptext 產生器（cryptext2.lovable.app，2026-12-20 實測核對）：
// 手寫風字形整段旋轉 180° 逐字讀成數字，解碼順序與原字相反、多對一、
// K/M/R/W 對應 2 位數字；數字 6 無對應字母（產生器亦然）。
// 字形為本專案自製 SVG 筆畫（60×80 座標）：正看讀字母、旋轉 180° 讀對應數字。
// 三種模式：名字模式（輸入單字→翻出數字）、反向選字（輸入數字→字典挑字）、
// 助手推送（relay / 深連結）。翻出的 4 碼若是合法時間，翻轉畫面內直接揭曉時間。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FlipCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GLYPH_W = 60;
  const GLYPH_H = 80;

  // 字母 → 數字（Cryptext 產生器對照表，2026-12-20 實測：全字母串
  // ABCDEFGHIJKLMNOPQRSTUVWXYZ → 277141015210004417711149130080 逐字拆解核對，
  // 並以 APPLE→37000、TAIWAN→4014101、MAGIC→019041、JAZZ→2201、FOX→701 驗證）
  const LETTER_DIGIT = {
    A: '0', B: '8', C: '0', D: '0', E: '3', F: '1', G: '9', H: '4',
    I: '1', J: '1', K: '71', L: '7', M: '41', N: '4', O: '0', P: '0',
    Q: '0', R: '21', S: '5', T: '1', U: '0', V: '1', W: '14', X: '7',
    Y: '7', Z: '2'
  };

  // 數字塊 → 代表字母（反向選字 fallback 解析用；每塊翻轉後必回該數字塊）
  // 數字 6 無對應字母：含 6 的數字串無法組成單字（與產生器行為一致）
  const PRIMARY_DIGIT_LETTER = {
    '0': 'O', '1': 'I', '2': 'Z', '3': 'E', '4': 'H',
    '5': 'S', '7': 'L', '8': 'B', '9': 'G',
    '14': 'W', '21': 'R', '41': 'M', '71': 'K'
  };

  // 自製字形：每字母一組 SVG path（viewBox 0 0 60 80，筆畫式手寫風）
  // 設計原則：正看讀字母；整組旋轉 180° 後讀 LETTER_DIGIT 對應數字。
  // 2 位數字字母（K=71、M=41、R=21、W=14）以左右兩半構成：旋轉後左半讀第一位、
  // 右半讀第二位（即正看時右半 = 第一位數字旋轉形、左半 = 第二位數字旋轉形）。
  const GLYPHS = {
    A: ['M16 70 C14 50 18 30 24 18 C27 12 33 12 36 18 C42 30 46 50 44 70', 'M19 50 C26 45 34 45 41 50'],
    B: ['M18 10 V70', 'M18 12 C30 8 42 12 42 24 C42 34 32 39 18 39', 'M18 39 C34 38 46 44 46 55 C46 67 34 72 18 70'],
    C: ['M47 20 C43 10 34 6 27 8 C14 11 7 24 7 40 C7 56 14 69 27 72 C38 74 47 65 49 50'],
    D: ['M18 10 C16 30 16 50 18 70', 'M18 10 C34 8 49 20 49 40 C49 60 34 72 18 70'],
    E: ['M46 14 C38 9 20 9 16 16 C13 21 13 28 14 34 C15 39 20 41 27 41 H40', 'M14 34 C14 48 14 60 18 66 C24 72 38 72 46 66'],
    F: ['M20 70 V12 H45', 'M45 12 C46 16 45 20 42 23', 'M20 38 H38'],
    G: ['M47 22 C42 12 34 8 28 9 C15 11 8 24 8 40 C8 56 15 69 28 71 C40 72 49 64 49 52 V42 H31'],
    H: ['M15 8 V70', 'M15 40 H44', 'M44 40 V70', 'M44 40 L15 70'],
    I: ['M30 12 V68', 'M19 12 H41', 'M19 68 H41'],
    J: ['M20 12 H46', 'M44 12 V48 C44 62 36 70 26 70 C18 70 13 64 13 56'],
    K: ['M14 8 V70', 'M46 10 L17 36', 'M17 36 L28 56 H49'],
    L: ['M19 8 L15 67 H47'],
    M: ['M9 70 V10', 'M9 10 L24 36', 'M24 40 H48', 'M48 10 V70', 'M48 40 L30 70'],
    N: ['M14 70 V10', 'M14 10 L44 42', 'M14 42 H44', 'M44 26 V70'],
    O: ['M30 10 C46 10 52 24 52 40 C52 56 46 70 30 70 C14 70 8 56 8 40 C8 24 14 10 30 10 Z'],
    P: ['M20 70 C18 52 18 30 20 12 H33 C46 12 52 20 52 29 C52 39 46 47 33 47 H21 C24 56 27 63 32 68'],
    Q: ['M30 9 C45 9 51 23 51 39 C51 55 45 69 30 69 C15 69 9 55 9 39 C9 23 15 9 30 9 Z', 'M34 54 L46 66'],
    R: ['M15 70 V10 H31 C44 10 50 18 50 28 C50 38 44 46 31 46 H15', 'M30 46 L40 60 H51'],
    S: ['M47 14 H21 C14 14 12 21 14 28 C16 35 23 38 30 40 C39 42 47 46 45 55 C43 63 36 67 28 66 L14 62'],
    T: ['M10 12 H50', 'M30 12 V68'],
    U: ['M24 10 C16 15 12 28 13 44 C14 60 20 71 30 71 C40 71 46 60 47 44 C48 28 44 15 36 10'],
    V: ['M20 10 V69', 'M20 69 L42 30'],
    W: ['M9 8 L15 70', 'M15 40 H34', 'M15 40 L34 70', 'M34 70 L46 12', 'M46 12 V70'],
    X: ['M11 10 L48 70', 'M48 10 L25 38 L8 38'],
    Y: ['M9 10 L30 34 L50 10', 'M30 34 V58 H48'],
    Z: ['M12 13 H47 C41 28 29 43 17 57 C23 64 36 68 49 65']
  };

  // 內建字典：常用英文單字與名字（4–6 字母為主），依對照表預算數字索引。
  // 反向選字查無完全吻合時，改用 PRIMARY_DIGIT_LETTER 生成代碼字（不空白、不報錯）。
  const DICTIONARY = [
    'MAGIC', 'LOVE', 'LUCK', 'STAR', 'MOON', 'GOLD', 'FIRE', 'WIND', 'RAIN', 'SNOW',
    'KING', 'QUEEN', 'HERO', 'BABY', 'GIRL', 'LADY', 'ANGEL', 'DREAM', 'HAPPY', 'SMILE',
    'HEART', 'LIGHT', 'NIGHT', 'WORLD', 'PEACE', 'POWER', 'SUPER', 'GREAT', 'BEST', 'GOOD',
    'COOL', 'FREE', 'WILD', 'BLUE', 'PINK', 'ROSE', 'LILY', 'IRIS', 'RUBY', 'JADE',
    'PEARL', 'OPAL', 'COIN', 'CASH', 'RICH', 'BANK', 'TIME', 'LIFE', 'SOUL', 'MIND',
    'BODY', 'HAND', 'EYES', 'FACE', 'HAIR', 'KISS', 'SONG', 'DANCE', 'MUSIC', 'ROCK',
    'JAZZ', 'BEAT', 'TUNE', 'PLAY', 'GAME', 'ACE', 'CARD', 'DICE', 'TRICK', 'SHOW',
    'STAGE', 'FAME', 'ROAD', 'HOME', 'TOWN', 'CITY', 'LAKE', 'SKY', 'BIRD', 'FISH',
    'LION', 'TIGER', 'BEAR', 'WOLF', 'HORSE', 'EAGLE', 'HAWK', 'DOVE', 'SWAN', 'DEER',
    'FROG', 'SNAKE', 'DRAGON', 'APPLE', 'PEACH', 'GRAPE', 'LEMON', 'MANGO', 'BERRY', 'MELON',
    'CAKE', 'CANDY', 'HONEY', 'SUGAR', 'COFFEE', 'MILK', 'WINE', 'BEER', 'PIZZA', 'SUSHI',
    'RAMEN', 'BREAD', 'BOOK', 'PAGE', 'WORD', 'CODE', 'LOCK', 'DOOR', 'GATE', 'WALL',
    'ROOM', 'HOUSE', 'CASTLE', 'TOWER', 'BRIDGE', 'RIVER', 'OCEAN', 'ISLAND', 'FOREST', 'GARDEN',
    'FLOWER', 'TREE', 'LEAF', 'GRASS', 'STONE', 'SAND', 'WAVE', 'CLOUD', 'STORM', 'THUNDER',
    'WINTER', 'SUMMER', 'SPRING', 'AUTUMN', 'SEASON', 'MORNING', 'EVENING', 'SUNSET', 'SUNRISE', 'FRIEND',
    'FAMILY', 'MOTHER', 'FATHER', 'SISTER', 'BROTHER', 'CHILD', 'PEOPLE', 'WOMAN', 'GENTLE', 'BRAVE',
    'STRONG', 'SMART', 'KIND', 'SWEET', 'CUTE', 'PRETTY', 'BEAUTY', 'CHARM', 'GRACE', 'GLORY',
    'HONOR', 'PRIDE', 'HOPE', 'FAITH', 'TRUTH', 'WIZARD', 'WITCH', 'FAIRY', 'GHOST', 'SPIRIT',
    'HEAVEN', 'EARTH', 'MARS', 'VENUS', 'JUPITER', 'SATURN', 'COMET', 'METEOR', 'GALAXY', 'COSMOS',
    'LUNAR', 'SOLAR', 'ORBIT', 'ROCKET', 'PLANET', 'TAIPEI', 'TAIWAN', 'TOKYO', 'OSAKA', 'SEOUL',
    'PARIS', 'LONDON', 'ROME', 'BERLIN', 'MADRID', 'JAPAN', 'KOREA', 'CHINA', 'INDIA', 'FRANCE',
    'ITALY', 'SPAIN', 'AMERICA', 'CANADA', 'MEXICO', 'BRAZIL', 'EGYPT', 'GREECE', 'TURKEY', 'DUBAI',
    'HAWAII', 'BALI', 'NICK', 'JOHN', 'MIKE', 'DAVID', 'PETER', 'PAUL', 'MARK', 'LUKE',
    'ADAM', 'RYAN', 'KEVIN', 'BRIAN', 'JASON', 'JUSTIN', 'CHRIS', 'ALEX', 'ERIC', 'STEVE',
    'JACK', 'MAX', 'KEN', 'IAN', 'EVAN', 'OWEN', 'MARY', 'ANNA', 'EMMA', 'LUCY',
    'MAY', 'JUNE', 'APRIL', 'EVE', 'MIA', 'ZOE', 'LUNA', 'NOVA', 'STELLA', 'AURORA',
    'DIANA', 'ATHENA', 'FREYA', 'ISABEL', 'SOPHIA', 'OLIVIA', 'AVA', 'ELLA', 'CHLOE', 'PENNY',
    'DAISY', 'VIOLET', 'SCARLET', 'AMBER', 'CRYSTAL', 'DIAMOND', 'SAPPHIRE', 'EMERALD', 'TOPAZ', 'GARNET',
    'QUARTZ', 'SILVER', 'GOLDEN', 'BRONZE', 'COPPER', 'IRON', 'STEEL', 'CORAL', 'IVORY', 'EBONY',
    'VELVET', 'SILK', 'SATIN', 'LINEN', 'COTTON', 'DENIM', 'LEATHER', 'WOOL', 'LACE', 'CROWN',
    'THRONE', 'SWORD', 'SHIELD', 'ARMOR', 'ARROW', 'SPEAR', 'HELMET', 'CAPE', 'WAND', 'SPELL',
    'POTION', 'SCROLL', 'RUNE', 'AMULET', 'FLAME', 'EMBER', 'SPARK', 'BLAZE', 'FROST', 'MIST',
    'BREEZE', 'TEMPEST', 'CYCLONE', 'TORNADO', 'TIDE', 'SURF', 'PEAK', 'CLIFF', 'CAVE', 'VALLEY',
    'CANYON', 'DESERT', 'OASIS', 'MEADOW', 'HARBOR', 'PORT', 'DOCK', 'PIER', 'SHIP', 'BOAT',
    'SAIL', 'ANCHOR', 'COMPASS', 'TRAVEL', 'JOURNEY', 'VOYAGE', 'QUEST', 'EXPLORE', 'WANDER', 'DRIFT',
    'SOAR', 'GLIDE', 'DIVE', 'SWIM', 'JUMP', 'LEAP', 'SPIN', 'TWIRL', 'SING', 'LAUGH',
    'WINK', 'GAZE', 'SHINE', 'GLOW', 'SPARKLE', 'GLITTER', 'BRIGHT', 'VIVID', 'CLEAR', 'PURE',
    'TRUE', 'REAL', 'RARE', 'UNIQUE', 'SPECIAL', 'SECRET', 'HIDDEN', 'MYSTIC', 'SACRED', 'ETERNAL',
    'INFINITE', 'ENDLESS', 'TIMELESS', 'YOUNG', 'FRESH', 'NOVEL', 'ALPHA', 'BETA', 'GAMMA', 'DELTA',
    'OMEGA', 'SIGMA', 'THETA', 'ZETA', 'KAPPA', 'THREE', 'FOUR', 'FIVE', 'SEVEN', 'EIGHT',
    'NINE', 'FIRST', 'SECOND', 'THIRD', 'FINAL', 'ULTRA', 'MEGA', 'HYPER', 'PRIME', 'ROYAL',
    'NOBLE', 'REGAL', 'GRAND', 'MIGHTY', 'TENDER', 'SOFT', 'SMOOTH', 'SILKY', 'PLUSH', 'COZY',
    'WARM', 'MILD', 'CARAMEL', 'VANILLA', 'COCOA', 'MOCHA', 'LATTE', 'MINT', 'BASIL', 'THYME',
    'SAGE', 'LAVENDER', 'JASMINE', 'ORCHID', 'TULIP', 'BLOOM', 'PETAL', 'STEM', 'ROOT', 'BRANCH',
    'VINE', 'MOSS', 'FERN', 'ACORN', 'PINE', 'MAPLE', 'BIRCH', 'CEDAR', 'WILLOW', 'PALM',
    'BAMBOO', 'SAKURA', 'CHERRY', 'BLOSSOM', 'LUCKY', 'FORTUNE', 'DESTINY', 'FATE', 'KARMA', 'BLESS',
    'MERCY', 'HARMONY', 'BALANCE', 'SERENE', 'CALM', 'STILL', 'QUIET', 'SILENT', 'MELLOW', 'BOLD',
    'FEARLESS', 'DARING', 'HEROIC', 'PROUD', 'SWIFT', 'RAPID', 'QUICK', 'FAST', 'SPEED', 'ZOOM',
    'DASH', 'RUSH', 'BOLT', 'ABLE', 'AREA', 'ARMY', 'ATOM', 'AUNT', 'AUTO', 'AWAY',
    'BACK', 'BALL', 'BAND', 'BARK', 'BARN', 'BASE', 'BATH', 'BEAD', 'BEAM', 'BEAN',
    'BEEF', 'BEEN', 'BELL', 'BELT', 'BEND', 'BENT', 'BIAS', 'BIKE', 'BILL', 'BIND',
    'BITE', 'BLOW', 'BLUR', 'BOIL', 'BOMB', 'BOND', 'BONE', 'BOOM', 'BOOT', 'BORE',
    'BORN', 'BOSS', 'BOTH', 'BOWL', 'BULK', 'BULL', 'BUMP', 'BURN', 'BURY', 'BUSH',
    'BUSY', 'BUZZ', 'BYTE', 'CAGE', 'CAME', 'CAMP', 'CANE', 'CARE', 'CART', 'CASE',
    'CAST', 'CELL', 'CHAT', 'CHEF', 'CHEW', 'CHIN', 'CHIP', 'CHOP', 'CLAD', 'CLAM',
    'CLAN', 'CLAP', 'CLAW', 'CLAY', 'CLIP', 'CLUB', 'CLUE', 'COAL', 'COAT', 'COIL',
    'COLT', 'COMB', 'COME', 'CONE', 'COOK', 'COPE', 'COPY', 'CORD', 'CORE', 'CORK',
    'CORN', 'COST', 'CRAB', 'CREW', 'CRIB', 'CROP', 'CROW', 'CUBE', 'CURE', 'CURL',
    'CURB', 'DALE', 'DAME', 'DAMP', 'DARE', 'DARK', 'DART', 'DATA', 'DATE', 'DAWN',
    'DAYS', 'DEAD', 'DEAF', 'DEAL', 'DEAN', 'DEAR', 'DEBT', 'DECK', 'DEED', 'DEEP',
    'DENT', 'DENY', 'DESK', 'DIAL', 'DIED', 'DIET', 'DIME', 'DINE', 'DIRE', 'DIRT',
    'DISC', 'DISH', 'DISK', 'DOES', 'DOLL', 'DOME', 'DONE', 'DOOM', 'DOSE', 'DOTS',
    'DOWN', 'DRAG', 'DRAW', 'DREW', 'DRIP', 'DROP', 'DRUG', 'DRUM', 'DUAL', 'DUCK',
    'DULL', 'DUMB', 'DUMP', 'DUNE', 'DUSK', 'DUST', 'DUTY', 'EACH', 'EAGER', 'EARL',
    'EARN', 'EASE', 'EAST', 'EASY', 'ECHO', 'EDGE', 'EDIT', 'ELSE', 'EMIT', 'EPIC',
    'ETCH', 'EVEN', 'EVER', 'EVIL', 'EXAM', 'EXIT', 'FACT', 'FADE', 'FAIL', 'FAIR',
    'FAKE', 'FALL', 'FANCY', 'FANG', 'FARM', 'FAWN', 'FEAR', 'FEAT', 'FEED', 'FEEL',
    'FEET', 'FELL', 'FELT', 'FEND', 'FEUD', 'FILE', 'FILL', 'FILM', 'FIND', 'FINE',
    'FIRM', 'FIST', 'FLAG', 'FLAP', 'FLAT', 'FLAW', 'FLEA', 'FLED', 'FLEE', 'FLEW',
    'FLEX', 'FLIP', 'FLIT', 'FLOG', 'FLOP', 'FLOW', 'FLUE', 'FLUX', 'FOAL', 'FOAM',
    'FOIL', 'FOLD', 'FOLK', 'FOND', 'FONT', 'FOOD', 'FOOL', 'FOOT', 'FORD', 'FORE',
    'FORK', 'FORM', 'FORT', 'FOUL', 'FOWL', 'FOXY', 'FRET', 'FROM', 'FUEL', 'FULL',
    'FUME', 'FUND', 'FUNK', 'FURY', 'FUSE', 'FUSS', 'GAIN', 'GALA', 'GALE', 'GANG',
    'GAPE', 'GARB', 'GEAR', 'GEEK', 'GEMS', 'GENE', 'GENT', 'GERM', 'GIFT', 'GILD',
    'GILL', 'GIRD', 'GIST', 'GIVE', 'GLAD', 'GLEN', 'GLIB', 'GLOB', 'GLUE', 'GLUM',
    'GLUT', 'GNAT', 'GNAW', 'GOAD', 'GOAL', 'GOAT', 'GODS', 'GOER', 'GOES', 'GOLF',
    'GONE', 'GONG', 'GOOF', 'GOON', 'GORE', 'GORY', 'GOUT', 'GOWN', 'GRAB', 'GRAD',
    'GRAY', 'GREW', 'GREY', 'GRID', 'GRIM', 'GRIN', 'GRIP', 'GRIT', 'GROW', 'GRUB',
    'GULF', 'GULL', 'GULP', 'GUMS', 'GUNK', 'GURU', 'GUSH', 'GUST', 'GUTS', 'GUYS',
    'GYMS', 'HAIL', 'HALE', 'HALF', 'HALL', 'HALO', 'HALT', 'HANG', 'HANK', 'HARD',
    'HARE', 'HARK', 'HARM', 'HARP', 'HASH', 'HATE', 'HAUL', 'HAVE', 'HAZE', 'HAZY',
    'HEAD', 'HEAL', 'HEAP', 'HEAR', 'HEAT', 'HECK', 'HEED', 'HEEL', 'HEFT', 'HEIR',
    'HELD', 'HELL', 'HELM', 'HELP', 'HEMP', 'HENS', 'HERB', 'HERD', 'HERE', 'HERS',
    'HEWN', 'HICK', 'HIDE', 'HIGH', 'HIKE', 'HILL', 'HILT', 'HIND', 'HINT', 'HIPS',
    'HIRE', 'HISS', 'HITS', 'HIVE', 'HOAR', 'HOAX', 'HOBO', 'HOCK', 'HOGS', 'HOLD',
    'HOLE', 'HOLT', 'HOLY', 'HONE', 'HONK', 'HOOD', 'HOOF', 'HOOK', 'HOOP', 'HOOT',
    'HORN', 'HOSE', 'HOST', 'HOTS', 'HOUR', 'HOWL', 'HUED', 'HUES', 'HUFF', 'HUGE',
    'HUGS', 'HULA', 'HULK', 'HULL', 'HUMP', 'HUNG', 'HUNK', 'HUNT', 'HURL', 'HURT',
    'HUSH', 'HUSK', 'HUTS', 'HYMN', 'HYPE', 'ICED', 'ICON', 'IDEA', 'IDLE', 'IDOL',
    'IFFY', 'ILKS', 'ILLS', 'IMAM', 'IMPS', 'INCH', 'INFO', 'INKS', 'INNS', 'IONS',
    'IOTA', 'ISLE', 'ITEM', 'JAIL', 'JAMS', 'JARS', 'JEAN', 'JEEP', 'JEER', 'JELL',
    'JERK', 'JEST', 'JETS', 'JIBE', 'JILT', 'JINK', 'JINX', 'JIVE', 'JOBS', 'JOCK',
    'JOGS', 'JOIN', 'JOKE', 'JOLT', 'JOSH', 'JOTS', 'JOWL', 'JOYS', 'JUDO', 'JUGS',
    'JUNK', 'JUST', 'JUTE', 'KALE', 'KAMI', 'KANE', 'KARA', 'KART', 'KAVA', 'KAYS',
    'KEEL', 'KEEN', 'KEEP', 'KEGS', 'KELP', 'KEPT', 'KERB', 'KERF', 'KERN', 'KETO',
    'KEYS', 'KHAN', 'KIBE', 'KICK', 'KIDS', 'KIER', 'KILL', 'KILN', 'KILO', 'KILT',
    'KINA', 'KINE', 'KINK', 'KINS', 'KIRK', 'KITE', 'KITH', 'KITS', 'KIWI', 'KNEE',
    'KNEW', 'KNIT', 'KNOB', 'KNOT', 'KNOW', 'KOBO', 'KOHL', 'KOLA', 'KOLO', 'KONG',
    'KOOK', 'KORE', 'KORU', 'KOTO', 'KRIS', 'KUDU', 'KUNA', 'KURU', 'KYAT', 'LABS',
    'LACK', 'LACY', 'LADE', 'LADS', 'LAGS', 'LAID', 'LAIN', 'LAIR', 'LAMA', 'LAMB',
    'LAME', 'LAMP', 'LAND', 'LANE', 'LANG', 'LANK', 'LANT', 'LAPS', 'LARD', 'LARK',
    'LASE', 'LASH', 'LASS', 'LAST', 'LATE', 'LATH', 'LATS', 'LAUD', 'LAVA', 'LAVE',
    'LAWN', 'LAWS', 'LAYS', 'LAZE', 'LAZY', 'LEAD', 'LEAK', 'LEAN', 'LECH', 'LEER',
    'LEES', 'LEET', 'LEFT', 'LEGS', 'LEIS', 'LEND', 'LENS', 'LENT', 'LEON', 'LEPT',
    'LESS', 'LEST', 'LETS', 'LEVY', 'LEWD', 'LEYS', 'LIAR', 'LIBS', 'LICE', 'LICK',
    'LIDO', 'LIDS', 'LIED', 'LIEF', 'LIEN', 'LIER', 'LIES', 'LIEU', 'LIFT', 'LIKE',
    'LILA', 'LILO', 'LILT', 'LIMA', 'LIMB', 'LIME', 'LIMN', 'LIMO', 'LIMP', 'LIMY',
    'LINA', 'LIND', 'LINE', 'LING', 'LINK', 'LINN', 'LINO', 'LINT', 'LINY', 'LIPA',
    'LIPE', 'LIPO', 'LIPS', 'LIRA', 'LIRE', 'LIRK', 'LISP', 'LIST', 'LITE', 'LITH',
    'LITS', 'LIVE', 'LIZA', 'LOAD', 'LOAF', 'LOAM', 'LOAN', 'LOBE', 'LOCO', 'LODE',
    'LOFT', 'LOGO', 'LOGS', 'LOIN', 'LOLL', 'LONE', 'LONG', 'LOOK', 'LOOM', 'LOON',
    'LOOP', 'LOOT', 'LOPE', 'LORD', 'LORE', 'LOSE', 'LOSS', 'LOST', 'LOTS', 'LOUD',
    'LOWS', 'LUGE', 'LULL', 'LULU', 'LUMP', 'LUNE', 'LUNG', 'LUNT', 'LURE', 'LURK',
    'LUSH', 'LUST', 'LUTE', 'LYLE', 'LYME', 'LYNE', 'LYNX', 'LYRA', 'LYRE', 'MACE',
    'MACK', 'MADE', 'MAGE', 'MAGI', 'MAID', 'MAIL', 'MAIN', 'MAKE', 'MALE', 'MALL',
    'MALT', 'MAMA', 'MANE', 'MANG', 'MANO', 'MANS', 'MANY', 'MAPS', 'MARA', 'MARC',
    'MARE', 'MARGE', 'MARL', 'MARM', 'MART', 'MASA', 'MASC', 'MASE', 'MASH', 'MASK',
    'MASS', 'MAST', 'MATE', 'MATH', 'MATS', 'MATT', 'MAUL', 'MAWS', 'MAXI', 'MAYA',
    'MAYO', 'MAZE', 'MAZY', 'MEAD', 'MEAL', 'MEAN', 'MEAT', 'MECH', 'MEEK', 'MEET',
    'MELD', 'MELL', 'MELT', 'MEMO', 'MEND', 'MENE', 'MENG', 'MENS', 'MENU', 'MEOW',
    'MERE', 'MERL', 'MESA', 'MESH', 'MESS', 'META', 'METE', 'METH', 'METS', 'MEWL',
    'MEWS', 'MEZE', 'MICA', 'MICE', 'MICH', 'MICK', 'MICO', 'MICS', 'MIDI', 'MIDS',
    'MIEN', 'MIFF', 'MIGS', 'MILE', 'MILL', 'MILO', 'MILT', 'MIME', 'MINA', 'MINE',
    'MING', 'MINI', 'MINK', 'MINO', 'MINS', 'MINX', 'MIRA', 'MIRE', 'MIRK', 'MIRL',
    'MIRS', 'MIRV', 'MIRY', 'MISC', 'MISE', 'MISH', 'MISO', 'MISS', 'MITE', 'MITT',
    'MITY', 'MIXT', 'MOAN', 'MOAT', 'MOBE', 'MOBS', 'MOCK', 'MODS', 'MOER', 'MOGS',
    'MOHR', 'MOHS', 'MOIL', 'MOJO', 'MOKE', 'MOLA', 'MOLD', 'MOLE', 'MOLL', 'MOLT',
    'MOLY', 'MOME', 'MOMO', 'MOMS', 'MONA', 'MONE', 'MONK', 'MONO', 'MONS', 'MONT',
    'MONY', 'MOOD', 'MOOG', 'MOOL', 'MOOR', 'MOOS', 'MOOT', 'MOPE', 'MOPS', 'MORA',
    'MORC', 'MORE', 'MORG', 'MORI', 'MORN', 'MORS', 'MORT', 'MORU', 'MORY', 'MOSH',
    'MOSK', 'MOST', 'MOTE', 'MOTH', 'MOTS', 'MOTT', 'MOTU', 'MOUF', 'MOUL', 'MOUN',
    'MOUR', 'MOUS', 'MOUT', 'MOVE', 'MOWS', 'MOXA', 'MOZO', 'MUCH', 'MUCK', 'MUDS',
    'MUFF', 'MUGY', 'MUIL', 'MUIR', 'MULE', 'MULL', 'MUMS', 'MUNA', 'MUND', 'MUNE',
    'MUNG', 'MUNI', 'MUNN', 'MUNS', 'MUNT', 'MUON', 'MURA', 'MURE', 'MURI', 'MURL',
    'MURM', 'MURN', 'MURO', 'MURR', 'MURS', 'MURT', 'MURU', 'MURY', 'MUSA', 'MUSE',
    'MUSH', 'MUSK', 'MUSO', 'MUSS', 'MUST', 'MUSU', 'MUSY', 'MUTE', 'MUTI', 'MUTT',
    'MUTU', 'MUTY', 'NAIL', 'NAME', 'NAPE', 'NAPS', 'NARC', 'NARD', 'NARE', 'NARK',
    'NARY', 'NASA', 'NASE', 'NASH', 'NAST', 'NATE', 'NAVE', 'NAVY', 'NAWN', 'NAWS',
    'NAYS', 'NAZE', 'NAZY', 'NEAL', 'NEAP', 'NEAR', 'NEAT', 'NECK', 'NEED', 'NEEM',
    'NEEN', 'NEEP', 'NEER', 'NEES', 'NEET', 'NEFF', 'NEGE', 'NEGL', 'NEST', 'NETS',
    'NEWS', 'NEXT', 'NICE', 'NINA', 'NOISE', 'NONE', 'NOON', 'NORM', 'NOSE', 'NOTE',
    'NOW', 'NUMB', 'NURSE', 'NUT', 'OAK', 'OAR', 'OATH', 'OATS', 'OBEY', 'OBOE',
    'OBTAIN', 'OCCUR', 'OCTAL', 'ODD', 'ODDS', 'ODE', 'ODOR', 'ODOUR', 'OFF', 'OFFER',
    'OFFICE', 'OFTEN', 'OGRE', 'OIL', 'OLD', 'OLIVE', 'OLLA', 'OLOGY', 'OLYMPIC', 'OMAN',
    'OMEN', 'OMIT', 'ONCE', 'ONE', 'ONION', 'ONLINE', 'ONLY', 'ONTO', 'ONYX', 'OOZE',
    'OOZY', 'OPEN', 'OPERA', 'OPINE', 'OPIUM', 'OPTIC', 'ORAL', 'ORCA', 'ORDAIN', 'ORDER',
    'ORE', 'ORGAN', 'ORIEL', 'ORIGIN', 'ORIOLE', 'ORION', 'ORISON', 'ORLE', 'ORMOLU', 'ORNATE',
    'ORNIS', 'ORO', 'OROGENY', 'OROID', 'OROLOGY', 'ORPHAN', 'ORPHIC', 'ORPIN', 'ORPINE', 'ORRERY',
    'ORRIS', 'ORTHO', 'ORTOLAN', 'ORTS', 'ORVAL', 'ORVET', 'ORY', 'ORYX', 'OSMIC', 'OSMIUM',
    'OSMOSE', 'OSMOTIC', 'OSPREY', 'OSPREYS', 'OSSA', 'OSSARY', 'OSSEIN', 'OSSEOUS', 'OSSET', 'OSTRICH',
    'OTTER', 'OTTERS', 'OTTAWA', 'OTTOMAN', 'OTTOMANS', 'OSAGE', 'OSCAR', 'OSMAN', 'OUCH', 'OUGHT',
    'OUNCE', 'OUR', 'OURS', 'OUSE', 'OUST', 'OUT', 'OUTER', 'OUTFIT', 'OUTGO', 'OUTLAW',
    'OUTLET', 'OUTLINE', 'OUTPUT', 'OUTSET', 'OUTSIDE', 'OUTTAKE', 'OUTWARD', 'OUTWIT', 'OVAL', 'OVALS',
    'OVARY', 'OVATE', 'OVEN', 'OVER', 'OVERT', 'OVERTLY', 'OVERTURE', 'OVERTURN', 'OVERUSE', 'OVERVIEW',
    'OVERWORK', 'OVERWORN', 'OVERZEAL', 'PACE', 'PACK', 'PACT', 'PADDLE', 'PADDY', 'PADRE', 'PAELLA',
    'PAGAN', 'PAID', 'PAIL', 'PAIN', 'PAINT', 'PAIR', 'PAISLEY', 'PALACE', 'PALATE', 'PALE',
    'PALETTE', 'PALMS', 'PALPABLE', 'PALPATE', 'PANDA', 'PANEL', 'PANIC', 'PANTRY', 'PANTS', 'PAPER',
    'PAPAYA', 'PARADE', 'PARADISE', 'PARADOX', 'PARAGON', 'PARALLAX', 'PARALLEL', 'PARALYZE', 'PARANOID', 'PARAPET',
    'PARASITE', 'PARASOL', 'QUAINT', 'QUAKE', 'QUALITY', 'QUALM', 'QUANDARY', 'QUANTITY', 'QUANTUM', 'QUARREL',
    'QUARRY', 'QUARTER', 'QUARTET', 'QUASH', 'QUASI', 'QUATRAIN', 'QUAVER', 'QUAY', 'QUEASY', 'QUEER',
    'QUELL', 'QUENCH', 'QUERY', 'QUESTION', 'QUEUE', 'QUICKEST', 'QUICKLY', 'RABBIT', 'RABBLE', 'RABID',
    'RABIES', 'RABIN', 'RABINET', 'RABINETA', 'RACCOON', 'RACE', 'RACER', 'RACES', 'RACHEL', 'RACIAL',
    'RACIER', 'RACIEST', 'RACILY', 'RACINESS', 'RACING', 'RACISM', 'RACIST', 'RACK', 'RACKET', 'RACKETS',
    'RACKETED', 'SABLE', 'SABOT', 'SABOTAGE', 'TABLE', 'TABLEAU', 'TABLEAUS', 'TABLEAUX', 'UGLY', 'UGLIER',
    'UGLIEST', 'UGLILY', 'UGLINESS', 'VACANT', 'VACATE', 'VACATED', 'VACATES', 'VACATING', 'VACATION', 'WABBLE',
    'WABBLER', 'WABBLERS', 'WABBLES', 'WABBLING', 'XANTHIC', 'XANTHIN', 'XANTHINE', 'YACHT', 'YACHTS', 'YACHTED',
    'YACHTER', 'YACHTERS', 'YACHTING', 'PARDON', 'PARENT', 'PARENTS', 'PARISH', 'PARITY', 'PARK', 'PARKA',
    'PARKAS', 'PARKED', 'PARKER', 'PARKERS', 'PARKING', 'PARKINGS', 'PEANUT', 'PEAR', 'PEARLS', 'PEASANT',
    'PEASANTS'
  ];

  function normalizeWord(input) {
    const w = String(input == null ? '' : input).toUpperCase().replace(/[^A-Z]/g, '');
    if (!w || w.length > 12) return null;
    return w;
  }

  function normalizeDigits(input) {
    const s = String(input == null ? '' : input).replace(/\D/g, '');
    return /^\d{4,6}$/.test(s) ? s : null;
  }

  function wordToDigits(word) {
    const w = normalizeWord(word);
    if (!w) return null;
    return w.split('').reverse().map(ch => LETTER_DIGIT[ch]).join('');
  }

  const DICT_INDEX = (() => {
    const idx = {};
    DICTIONARY.forEach(w => {
      const d = wordToDigits(w);
      if (d && d.length >= 4 && d.length <= 6 && !idx[d]) idx[d] = normalizeWord(w);
    });
    return idx;
  })();

  // 數字串 → 字母塊解析（DP）：每塊須為 PRIMARY_DIGIT_LETTER 的鍵。
  // 含數字 6（無對應字母）或無法切塊時回傳 null。
  function parseDigitChunks(d) {
    const n = d.length;
    const dp = new Array(n + 1).fill(null);
    dp[0] = [];
    for (let i = 0; i < n; i++) {
      if (!dp[i]) continue;
      for (const len of [2, 1]) {
        const chunk = d.slice(i, i + len);
        if (chunk.length === len && PRIMARY_DIGIT_LETTER[chunk] && !dp[i + len]) {
          dp[i + len] = dp[i].concat(chunk);
        }
      }
    }
    return dp[n];
  }

  function digitsToWord(digits) {
    const d = normalizeDigits(digits);
    if (!d) return null;
    const hit = DICT_INDEX[d];
    if (hit) return { word: hit, digits: d, source: 'dict' };
    const chunks = parseDigitChunks(d);
    if (!chunks) return null;
    const word = chunks.slice().reverse().map(c => PRIMARY_DIGIT_LETTER[c]).join('');
    return { word, digits: d, source: 'generated' };
  }

  function lookupWord(digits) {
    const d = normalizeDigits(digits);
    if (!d) return null;
    return DICT_INDEX[d] || null;
  }

  function timeOfDigits(digits) {
    const s = String(digits == null ? '' : digits);
    if (!/^\d{4}$/.test(s)) return null;
    const hour = Number(s.slice(0, 2)), minute = Number(s.slice(2, 4));
    return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
      ? { hour, minute, digits: s }
      : null;
  }
  function isValidTimeDigits(digits) { return !!timeOfDigits(digits); }

  function normalizeTarget(input) {
    if (!input || typeof input !== 'object') return null;
    const wordRaw = input.word != null ? input.word : input.flip;
    const digitsRaw = input.digits != null ? input.digits : input.flipnum;
    let mode = input.mode === 'reverse' || input.mode === 'name' ? input.mode : null;
    if (!mode) mode = digitsRaw != null ? 'reverse' : 'name';
    if (mode === 'reverse') {
      if (digitsRaw == null) return { mode: 'reverse' };
      const r = digitsToWord(digitsRaw);
      return r ? { mode: 'reverse', word: r.word, digits: r.digits, source: r.source } : null;
    }
    if (wordRaw == null) return { mode: 'name' };
    const w = normalizeWord(wordRaw);
    return w ? { mode: 'name', word: w, digits: wordToDigits(w), source: 'word' } : null;
  }

  function glyphPaths(word) {
    const w = normalizeWord(word);
    if (!w) return [];
    return w.split('').map(ch => ({ letter: ch, digit: LETTER_DIGIT[ch], paths: GLYPHS[ch].slice() }));
  }

  function alphaDelta(a, b) {
    if (a == null || b == null || !isFinite(a) || !isFinite(b)) return 0;
    let d = Math.abs(Number(a) - Number(b)) % 360;
    return d > 180 ? 360 - d : d;
  }
  function shouldFlipByAlpha(baseAlpha, alpha) {
    return alphaDelta(baseAlpha, alpha) >= 150;
  }

  function createSession(opts) {
    opts = opts || {};
    const presetWord = normalizeWord(opts.presetWord) || 'MAGIC';
    return {
      mode: opts.mode === 'reverse' ? 'reverse' : 'name',
      presetWord,
      chainEnabled: opts.chainEnabled !== false,
      word: null,
      digits: null,
      source: null,
      entry: '',
      phase: 'entry',

      setMode(m) {
        this.mode = m === 'reverse' ? 'reverse' : 'name';
        this.entry = '';
        return this.mode;
      },
      setPresetWord(w) {
        const n = normalizeWord(w);
        if (n) this.presetWord = n;
        return this.presetWord;
      },
      showWord(word) {
        const w = normalizeWord(word);
        if (!w) return { ok: false, reason: 'bad-word' };
        this.word = w;
        this.digits = wordToDigits(w);
        this.source = 'word';
        this.entry = '';
        this.phase = 'word';
        return { ok: true, word: w, digits: this.digits };
      },
      showPreset() { return this.showWord(this.presetWord); },
      showDigits(digits) {
        const r = digitsToWord(digits);
        if (!r) return { ok: false, reason: 'bad-digits' };
        this.word = r.word;
        this.digits = r.digits;
        this.source = r.source;
        this.entry = '';
        this.phase = 'word';
        return { ok: true, word: r.word, digits: r.digits, source: r.source };
      },
      applyTarget(target) {
        const hasPayload = target && (target.word != null || target.flip != null || target.digits != null || target.flipnum != null);
        const n = normalizeTarget(hasPayload || (target && target.mode) ? target : { mode: this.mode });
        if (!n) return { ok: false, reason: 'bad-target' };
        this.mode = n.mode;
        if (n.word == null) { this.phase = 'entry'; this.word = null; this.digits = null; this.entry = ''; return { ok: true, standby: true }; }
        return n.mode === 'reverse' ? this.showDigits(n.digits) : this.showWord(n.word);
      },
      pushDigit(d) {
        if (this.phase === 'flipped') return { ok: false, reason: 'flipped' };
        const digit = String(d == null ? '' : d);
        if (!/^\d$/.test(digit)) return { ok: false, reason: 'bad-digit' };
        if (this.entry.length >= 6) return { ok: false, reason: 'full', entry: this.entry };
        this.entry += digit;
        return { ok: true, entry: this.entry, complete: this.entry.length >= 4 };
      },
      backspace() {
        this.entry = this.entry.slice(0, -1);
        return this.entry;
      },
      clearEntry() {
        this.entry = '';
        return this.entry;
      },
      confirmEntry() {
        if (this.entry.length < 4) return { ok: false, reason: 'too-short', entry: this.entry };
        const d = this.entry;
        this.mode = 'reverse';
        return this.showDigits(d);
      },
      flip() {
        if (this.phase !== 'word') return { ok: false, reason: 'not-word' };
        this.phase = 'flipped';
        const t = this.chainEnabled ? timeOfDigits(this.digits) : null;
        return { ok: true, digits: this.digits, chainTime: t };
      },
      unflip() {
        if (this.phase !== 'flipped') return { ok: false, reason: 'not-flipped' };
        this.phase = 'word';
        return { ok: true };
      },
      chainTime() {
        return this.phase === 'flipped' && this.chainEnabled ? timeOfDigits(this.digits) : null;
      },
      reset() {
        this.phase = 'entry';
        this.word = null;
        this.digits = null;
        this.source = null;
        this.entry = '';
      },
      status() {
        return this.phase === 'flipped' ? 'flip-revealed' : this.phase === 'word' ? 'flip-word' : 'flip-entry';
      }
    };
  }

  return {
    GLYPH_W, GLYPH_H,
    LETTER_DIGIT, PRIMARY_DIGIT_LETTER, GLYPHS, DICTIONARY,
    normalizeWord, normalizeDigits,
    wordToDigits, digitsToWord, lookupWord, parseDigitChunks,
    timeOfDigits, isValidTimeDigits,
    normalizeTarget, glyphPaths,
    alphaDelta, shouldFlipByAlpha,
    createSession
  };
});
