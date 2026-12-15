/**
 * Initial master data: the 140 Cardial branches with their supervisor and region, from the
 * branch list spreadsheet (OTO report data). Arabic names come from the manual hourly report;
 * branches without one keep their English name until edited in the app.
 * Tuple: [display name, English name, branch code].
 */
export type SeedBranch = [name: string, nameEn: string, code: string];

export interface SeedRegion {
  name: string;
  nameEn: string;
  color: string;
  supervisors: { name: string; branches: SeedBranch[] }[];
}

export const SEED_REGIONS: SeedRegion[] = [
  {
    name: 'الوسطي',
    nameEn: 'Central',
    color: '#2E5E4E',
    supervisors: [
      {
        name: "احمد سعيد",
        branches: [
          ["جو مول", "Jaw Mall", '45'],
          ["الحديثي مول", "Al-Hadithi Mall", '46'],
          ["Riyadh Gallery", "Riyadh Gallery", '10'],
          ["شارع العليا - الرياض", "Olaya ST-Riyadh", '107'],
          ["Taibah-Riyadh", "Taibah-Riyadh", '14'],
          ["حياة مول", "Hayat mall", '144'],
          ["ذا جت", "The Jet", '230'],
        ],
      },
      {
        name: "مهيب توفيق",
        branches: [
          ["Atiaf Mall", "Atiaf Mall", '110'],
          ["روشن - الرياض", "Roshn-Riyadh", '142'],
          ["نخيل مول", "Nakheel Mall", '148'],
          ["غرناطة مول", "Granada Mall", '15'],
          ["Dammam ST-Riyadh", "Dammam ST-Riyadh", '224'],
          ["الحمراء مول", "Hamra Mall", '232'],
          ["شارع الغافقي", "Ghafiqi ST", '234'],
        ],
      },
      {
        name: "عمر امين قائد",
        branches: [
          ["Bathaa", "Bathaa", '7'],
          ["Salam mall", "Salam mall", '111'],
          ["لبن", "Laban", '150'],
          ["City  Mall", "City  Mall", '165'],
          ["Al Anoud Park", "Al Anoud Park", '214'],
          ["Qasir Mall", "Qasir Mall", '231'],
        ],
      },
      {
        name: "محمد الشهاري",
        branches: [
          ["العثيم مول", "Othaim mall", '112'],
          ["Al rabwa", "Al rabwa", '185'],
          ["Othaim mall", "Othaim mall", '25'],
          ["Riyadh mall", "Riyadh mall", '34'],
          ["التميمي - الرياض", "Tamimi-Riyadh", '37'],
          ["سكاي مول - الرياض", "Sky Mall-Riyadh", '40'],
          ["Sharqi Markets", "Sharqi Markets", '89'],
        ],
      },
    ],
  },
  {
    name: 'الجنوب',
    nameEn: 'South',
    color: '#8A5A2B',
    supervisors: [
      {
        name: "هائل سعيد",
        branches: [
          ["Azzan Mall", "Azzan Mall", '106'],
          ["كادي مول", "Cady Mall", '108'],
          ["Al Rashid Mall", "Al Rashid Mall", '192'],
          ["Burhan mall", "Burhan mall", '202'],
          ["صبيا مين ستريت", "Sabya Main Street", '217'],
          ["العارضة", "alaridah", '219'],
          ["Abu Arishah", "Abu Arishah", '65'],
          ["Samtah Gold Market", "Samtah Gold Market", '83'],
          ["Sarawat Mall", "Sarawat Mall", '84'],
          ["Al Darb Jizan", "Al Darb Jizan", '829'],
        ],
      },
      {
        name: "محمد زيد",
        branches: [
          ["gold market", "gold market", '212'],
          ["Al-Waha Mall", "Al-Waha Mall", '63'],
          ["Boulevard Khamis Mushait", "Boulevard Khamis Mushait", '109'],
          ["Mogan Park", "Mogan Park", '132'],
          ["مباني الأمير فهد", "Prince Fahd Buildings", '17'],
          ["خميس أفينيو", "Khamis Avenue", '186'],
          ["Al-Shabli Gallery", "Al-Shabli Gallery", '216'],
          ["Souk El Balad Khamis", "Souk El Balad Khamis", '813'],
          ["أدرس سنتر", "Address center", '197'],
        ],
      },
      {
        name: "نصر النجار",
        branches: [
          ["Dhahran Khamis", "Dhahran Khamis", '74'],
          ["Azam Mall", "Azam Mall", '133'],
          ["نجران بارك", "Najran Park", '178'],
          ["Sarat abidah", "Sarat abidah", '225'],
          ["Najran Mall", "Najran Mall", '47'],
          ["Hayat Mall", "Hayat Mall", '76'],
        ],
      },
      {
        name: "شوقي منصور",
        branches: [
          ["Gourmet", "Gourmet", '183'],
          ["Al Rashid Mall", "Al Rashid Mall", '196'],
          ["أبها زون", "Abha Zone", '201'],
          ["Alhizam", "Alhizam", '206'],
          ["لافاندا بارك", "Lavanda Park", '208'],
          ["أبها يارد", "Abha Yard", '237'],
          ["Abha Al-Mahala", "Abha Al-Mahala", '241'],
          ["بن مضيح", "bin mudhih", '32'],
        ],
      },
      {
        name: "فريد المصعبي",
        branches: [
          ["Al-Majardah Khamis Mushait", "Al-Majardah Khamis Mushait", '69'],
          ["AlBaha Mall", "AlBaha Mall", '175'],
          ["Gold Market Qunfudah", "Gold Market Qunfudah", '195'],
          ["النماص", "Namas", '209'],
          ["Othaim Baljurashi", "Othaim Baljurashi", '210'],
          ["الخيالة بلازا", "Al-Khayalah Plaza", '238'],
          ["الغنيم مول", "Al-Ghunaim Mall", '218'],
          ["Boulevard", "Boulevard", '235'],
        ],
      },
      {
        name: "حمدي صلاح",
        branches: [
          ["رانيا بلازا", "Rania Plaza", '174'],
          ["ستار مول", "Star Mall", '38'],
          ["Bisha", "Bisha", '50'],
          ["وادي الدواسر", "Wadi Al Dawasir", '81'],
        ],
      },
    ],
  },
  {
    name: 'الغربيه',
    nameEn: 'West',
    color: '#1F4E79',
    supervisors: [
      {
        name: "هيثم البخيتي",
        branches: [
          ["الشريع مول", "Sharia Mall", '138'],
          ["الضيافة مول", "Al Diyafa Mall", '127'],
          ["Terra Mall", "Terra Mall", '166'],
          ["مكة مول", "Mecca Mall", '184'],
        ],
      },
      {
        name: "ماجد الشعيبي",
        branches: [
          ["Al Dana Mall", "Al Dana Mall", '157'],
          ["ينبع البلد", "Yanbu Al Balad", '215'],
          ["Al Noor Mall", "Al Noor Mall", '123'],
          ["العالية سيتي مول", "Al-Alia City Mall", '146'],
          ["الراشد مول", "Al Rashid Mall", '222'],
        ],
      },
      {
        name: "عبدالعزيز احمد",
        branches: [
          ["Aziz Mall", "Aziz Mall", '120'],
          ["Al Yasmeen Mall", "Al Yasmeen Mall", '121'],
          ["أندلس مول", "Andalus Mall", '124'],
          ["Avent Mall", "Avent Mall", '159'],
          ["جدة بارك", "Jeddah Park", '164'],
          ["عرب مول", "Arab Mall", '177'],
          ["السلام مول", "Al Salam Mall", '204'],
          ["الحمدانية", "Al Hamdaniya", '227'],
          ["ذا فيلج", "The Village", '233'],
        ],
      },
      {
        name: "وضاح فاضل",
        branches: [
          ["برحة قزاز", "Barha Qazaz", '161'],
          ["الجوري مول", "Al Jouri Mall", '170'],
          ["العبيكان", "Obeikan", '20'],
          ["ذا بارك", "The Park", '240'],
        ],
      },
    ],
  },
  {
    name: 'الشرقيه',
    nameEn: 'East',
    color: '#5B2C6F',
    supervisors: [
      {
        name: "عبدالرحمن الذيفاني",
        branches: [
          ["Dhahran Mall", "Dhahran Mall", '141'],
          ["فينيسيا مول", "Venecia Mall", '16'],
          ["سيتي مول القطيف", "City Mall qatif", '211'],
          ["Al Hayat Plaza", "Al Hayat Plaza", '242'],
          ["أمواج مول", "Amwaj Mall", '41'],
          ["نخيل مول", "Nakheel Mall", '125'],
          ["Othaim Mall", "Othaim Mall", '130'],
          ["ويست أفينيو", "West Avenue", '136'],
          ["Dareen Mall", "Dareen Mall", '199'],
        ],
      },
      {
        name: "معاذ ردمان",
        branches: [
          ["العثيم مول", "Othaim Mall", '115'],
          ["Al Ahsa Mall", "Al Ahsa Mall", '156'],
          ["Popular village", "Popular village", '213'],
          ["بارك بلازا", "Barak Plaza", '220'],
          ["فوارس مول", "Fawares Mall", '802'],
        ],
      },
      {
        name: "على الكامل",
        branches: [
          ["العثيم مول", "Othaim Mall", '143'],
          ["الجبيل مول", "Jubail Mall", '155'],
          ["المجمع الوطنية", "almajmae alwataniah", '162'],
          ["Al Huwailat Center", "Al Huwailat Center", '168'],
          ["Al Makan Mall", "Al Makan Mall", '169'],
          ["Rafha", "Rafha", '226'],
          ["Othaim Mall", "Othaim Mall", '72'],
          ["Hafar Al-Batin, Panda", "Hafar Al-Batin, Panda", '816'],
        ],
      },
    ],
  },
  {
    name: 'الشماليه',
    nameEn: 'North',
    color: '#7B6D1F',
    supervisors: [
      {
        name: "مراد المفتي",
        branches: [
          ["سوق القصيم للذهب", "Qassim Gold Souk", '12'],
          ["الجديعي مول", "Al Jedaie Mall", '221'],
          ["النخيل بلازا", "Al Nakheel Plaza", '39'],
          ["عنيزة داون تاون", "Unaizah Downtown", '04'],
          ["Barzan Hail", "Barzan Hail", '104'],
          ["Othaim Mall", "Othaim Mall", '113'],
          ["العثيم مول", "Othaim Mall", '149'],
          ["Unaizah Blvd", "Unaizah Blvd", '172'],
          ["Hail Zone", "Hail Zone", '205'],
          ["طريق سليم", "Saleem Road", '236'],
        ],
      },
      {
        name: "عبدالملك علي",
        branches: [
          ["البساتين مول", "Al Basateen Mall", '102'],
          ["سوق الذهب الرس", "Ras Gold Market", '105'],
          ["Zulfi", "Zulfi", '173'],
          ["Afif Gold Market", "Afif Gold Market", '228'],
          ["Dawadmi Mall", "Dawadmi Mall", '58'],
          ["Majmaah", "Majmaah", '96'],
        ],
      },
      {
        name: "يوسف عبدالله",
        branches: [
          ["القريات", "Gurayat", '101'],
          ["تبوك بارك", "Tabuk Park", '119'],
          ["Al Jouf Plaza", "Al Jouf Plaza", '129'],
          ["Milagro Boutique", "Milagro Boutique", '134'],
          ["Hyper Panda Tabuk", "Hyper Panda Tabuk", '135'],
          ["Cities Al Jouf", "Cities Al Jouf", '153'],
          ["سوق الذهب عرعر", "Arar gold market", '181'],
          ["Othaim Mall", "Othaim Mall", '198'],
        ],
      },
    ],
  },
];

/**
 * Per-branch values [atBranch, completed, rejected] from the manual 16:00 report. They power the
 * "sample data" preview and the engine/report fixture tests.
 */
export const SAMPLE_COUNTS: Record<string, [number, number, number]> = {
  '45': [1, 0, 0],
  '230': [1, 1, 0],
  '46': [0, 2, 0],
  '107': [0, 2, 0],
  '144': [0, 6, 0],
  '15': [0, 1, 0],
  '142': [0, 1, 0],
  '148': [0, 1, 0],
  '232': [0, 0, 2],
  '234': [0, 0, 1],
  '150': [0, 3, 0],
  '40': [1, 1, 1],
  '37': [0, 1, 0],
  '112': [0, 1, 1],
  '217': [2, 1, 0],
  '108': [0, 1, 0],
  '219': [0, 1, 0],
  '17': [1, 0, 0],
  '186': [1, 0, 0],
  '197': [0, 2, 0],
  '178': [0, 1, 0],
  '32': [1, 0, 0],
  '201': [1, 0, 0],
  '237': [1, 0, 0],
  '208': [0, 1, 0],
  '209': [0, 2, 0],
  '218': [0, 1, 0],
  '238': [0, 1, 0],
  '38': [4, 2, 0],
  '81': [1, 1, 0],
  '174': [0, 1, 0],
  '184': [2, 0, 1],
  '138': [1, 1, 0],
  '127': [0, 3, 1],
  '146': [1, 0, 0],
  '215': [1, 0, 0],
  '222': [0, 1, 1],
  '233': [2, 3, 1],
  '204': [1, 0, 1],
  '124': [0, 1, 0],
  '164': [0, 1, 2],
  '177': [0, 1, 0],
  '227': [0, 1, 1],
  '240': [1, 1, 0],
  '20': [0, 1, 0],
  '161': [0, 0, 2],
  '170': [0, 1, 0],
  '16': [1, 0, 1],
  '41': [1, 0, 0],
  '125': [0, 1, 2],
  '136': [0, 2, 0],
  '211': [0, 0, 1],
  '220': [2, 1, 0],
  '115': [1, 1, 0],
  '802': [0, 0, 1],
  '143': [1, 0, 0],
  '162': [1, 0, 0],
  '155': [0, 3, 0],
  '12': [1, 1, 0],
  '04': [0, 2, 0],
  '39': [0, 1, 0],
  '149': [0, 0, 1],
  '221': [0, 2, 0],
  '236': [0, 1, 0],
  '102': [0, 2, 0],
  '105': [0, 0, 1],
  '101': [1, 1, 0],
  '119': [0, 1, 0],
  '181': [0, 1, 0],
};

/** Expected region totals of that report, used by tests. */
export const SAMPLE_EXPECTED_TOTALS: Record<string, [number, number, number]> = {
  الوسطي: [3, 20, 5],
  الجنوب: [12, 15, 0],
  الغربيه: [9, 15, 10],
  الشرقيه: [7, 8, 5],
  الشماليه: [2, 12, 2],
};
