
import { SongInfo, TranslationLine } from './geminiService';

const DB_NAME = 'LyricLoomDB';
const DB_VERSION = 2; 
const SONG_STORE_NAME = 'songs';


export interface SongData extends SongInfo {
  id?: number;
  originalLyrics?: string;
  transliterations?: Record<string, string>; 
  translations?: Record<string, TranslationLine[]>; 
}

let db: IDBDatabase;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (db) {
      return resolve(db);
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      console.error('Error opening database:', request.error);
      reject('Error opening database');
    };

    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const dbInstance = (event.target as IDBOpenDBRequest).result;
      
      let songStore: IDBObjectStore;
      if (!dbInstance.objectStoreNames.contains(SONG_STORE_NAME)) {
        songStore = dbInstance.createObjectStore(SONG_STORE_NAME, {
          keyPath: 'id',
          autoIncrement: true,
        });
        songStore.createIndex('title_artist_idx', ['title', 'artist'], { unique: true });
      } else {
        songStore = (event.target as IDBOpenDBRequest).transaction!.objectStore(SONG_STORE_NAME);
      }
      
      if (event.oldVersion < 2) {
        if (!songStore.indexNames.contains('language_idx')) {
          songStore.createIndex('language_idx', 'language', { unique: false });
        }
      }
    };
  });
}

export async function getSongByTitleAndArtist(title: string, artist: string): Promise<SongData | null> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(SONG_STORE_NAME, 'readonly');
        const store = transaction.objectStore(SONG_STORE_NAME);
        const index = store.index('title_artist_idx');
        const request = index.get([title, artist]);

        request.onsuccess = () => {
            resolve(request.result || null);
        };
        request.onerror = () => {
            console.error('DB get error:', request.error);
            reject('Failed to retrieve song from the database.');
        };
    });
}

export async function saveSong(songData: SongData): Promise<SongData> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(SONG_STORE_NAME, 'readwrite');
        const store = transaction.objectStore(SONG_STORE_NAME);
        const request = store.put(songData);

        request.onsuccess = (event) => {
            const id = (event.target as IDBRequest).result as number;
            const getRequest = store.get(id);
            getRequest.onsuccess = () => {
                resolve(getRequest.result);
            };
            getRequest.onerror = () => {
                reject('Failed to retrieve saved song data.');
            };
        };
        request.onerror = () => {
            console.error('DB save error:', request.error);
            reject('Failed to save song to the database.');
        };
    });
}


export async function getAvailableLanguages(): Promise<string[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(SONG_STORE_NAME, 'readonly');
        const store = transaction.objectStore(SONG_STORE_NAME);
        const request = store.openCursor();
        const languages = new Set<string>();

        request.onsuccess = (event) => {
            const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
            if (cursor) {
                if (cursor.value.language) {
                    languages.add(cursor.value.language);
                }
                cursor.continue();
            } else {
                const allLangs = Array.from(languages).sort();
                const filteredLangs = allLangs.filter(lang => lang.toLowerCase() !== 'english');
                resolve(filteredLangs);
            }
        };
        request.onerror = () => {
            console.error('DB cursor error:', request.error);
            reject('Failed to read languages from the database.');
        };
    });
}

export async function getSongsByLanguage(language: string): Promise<SongData[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(SONG_STORE_NAME, 'readonly');
        const store = transaction.objectStore(SONG_STORE_NAME);
        const index = store.index('language_idx');
        const request = index.getAll(language);

        request.onsuccess = () => {
            resolve(request.result || []);
        };
        request.onerror = () => {
            console.error('DB get by language error:', request.error);
            reject(`Failed to retrieve songs for language: ${language}.`);
        };
    });
}

export async function countSongs(): Promise<number> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(SONG_STORE_NAME, 'readonly');
        const store = transaction.objectStore(SONG_STORE_NAME);
        const request = store.count();
        request.onsuccess = () => {
            resolve(request.result);
        };
        request.onerror = () => {
            console.error('DB count error:', request.error);
            reject('Failed to count songs in the database.');
        };
    });
}

export async function getAllSongs(): Promise<SongData[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(SONG_STORE_NAME, 'readonly');
        const store = transaction.objectStore(SONG_STORE_NAME);
        const request = store.getAll();
        request.onsuccess = () => {
            resolve(request.result || []);
        };
        request.onerror = () => {
            console.error('DB get all error:', request.error);
            reject('Failed to retrieve all songs.');
        };
    });
}

export async function deleteAllSongs(): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(SONG_STORE_NAME, 'readwrite');
        const store = transaction.objectStore(SONG_STORE_NAME);
        const request = store.clear();
        request.onsuccess = () => {
            resolve();
        };
        request.onerror = () => {
            console.error('DB clear error:', request.error);
            reject('Failed to clear the song database.');
        };
    });
}

export async function bulkSaveSongs(songs: SongData[]): Promise<void> {
    for (const song of songs) {
        try {
            const existingSong = await getSongByTitleAndArtist(song.title, song.artist);
            if (existingSong && existingSong.id) {
                song.id = existingSong.id;
            } else {
                delete song.id;
            }
            await saveSong(song);
        } catch (error) {
            console.error(`Could not save or update song "${song.title}" during bulk operation:`, error);
        }
    }
}


const exampleSongs: SongData[] = [
  {
    "title": "Nilaave Vaa",
    "artist": "S. P. Balasubrahmanyam",
    "film": "Mouna Ragam",
    "composer": "Ilaiyaraaja",
    "lyricist": "Vaali",
    "language": "Tamil",
    "year": "1986",
    "decade": "1980s",
    "scale": "A minor"
  },
  {
    "title": "Krishna Nee Begane Baro",
    "artist": "Various Artists",
    "language": "Kannada",
    "raga": "Yamuna Kalyani",
    "composer": "Vyasatirtha",
    "lyricist": "Vyasatirtha",
    "year": "16th Century",
    "decade": "Pre-1900s"
  },
  {
    "title": "Chaleya",
    "artist": "Arijit Singh, Shilpa Rao",
    "film": "Jawan",
    "composer": "Anirudh Ravichander",
    "lyricist": "Kumaar",
    "language": "Hindi",
    "year": "2023",
    "decade": "2020s",
    "scale": "D Major"
  },
  {
    "title": "Samajavaragamana",
    "artist": "Sid Sriram",
    "film": "Ala Vaikunthapurramuloo",
    "composer": "Thaman S",
    "lyricist": "Seetharama Sastry",
    "language": "Telugu",
    "year": "2019",
    "decade": "2010s",
    "scale": "G minor"
  },
  {
    "title": "Titi Me Preguntó",
    "artist": "Bad Bunny",
    "film": "Un Verano Sin Ti",
    "composer": "Benito Martínez, MAG, La Paciencia",
    "lyricist": "Benito Martínez",
    "language": "Latin",
    "year": "2022",
    "decade": "2020s",
    "scale": "F# minor"
  },
  {
    "title": "Munbe Vaa",
    "artist": "Shreya Ghoshal, Naresh Iyer",
    "film": "Sillunu Oru Kaadhal",
    "composer": "A. R. Rahman",
    "lyricist": "Vaali",
    "language": "Tamil",
    "year": "2006",
    "decade": "2000s",
    "raga": "Bageshri"
  },
  {
    "title": "Malare",
    "artist": "Vijay Yesudas",
    "film": "Premam",
    "composer": "Rajesh Murugesan",
    "lyricist": "Shabareesh Varma",
    "language": "Malayalam",
    "year": "2015",
    "decade": "2010s",
    "scale": "C# minor"
  },
  {
    "title": "Spring Day",
    "artist": "BTS",
    "film": "You Never Walk Alone",
    "composer": "RM, Suga, Adora, \"hitman\" bang, Arlissa Ruppert, Peter Ibsen",
    "lyricist": "RM, Suga, Adora, \"hitman\" bang, Arlissa Ruppert, Peter Ibsen",
    "language": "K-Pop",
    "year": "2017",
    "decade": "2010s",
    "scale": "E-flat Major"
  },
  {
    "title": "Lemon",
    "artist": "Kenshi Yonezu",
    "film": "Lemon",
    "composer": "Kenshi Yonezu",
    "lyricist": "Kenshi Yonezu",
    "language": "J-Pop",
    "year": "2018",
    "decade": "2010s",
    "scale": "B Major"
  },
  {
    "title": "Nilave Mugam Kaattu",
    "artist": "S.P. Balasubrahmanyam, S. Janaki",
    "film": "Ejamaan",
    "composer": "Ilaiyaraaja",
    "lyricist": "Vaali",
    "language": "Tamil",
    "year": "1993",
    "decade": "1990s",
    "raga": "Sindhubhairavi",
    "originalLyrics": "M: நிலவே முகம் காட்டு\nஎனைப் பார்த்து ஒளி வீசு\nஅலை போல் சுதி மீட்டு\nஇனிதான மொழி பேசு\nஇளம் பூங்கொடியே\nஇது தாய் மடியே\n\nF: நிலவே முகம் காட்டு\nஎனைப் பார்த்து ஒளி வீசு\nஅலை போல் சுதி மீட்டு\nஇனிதான மொழி பேசு\nஅணைத்தேன் உனையே\nஇது தாய் மடியே\n\nM: நிலவே முகம் காட்டு\n\nF: பனி போல நீரின் ஓடையே\nகலங்கியதென்ன மாமா\nஇனிதான தென்றல் உன்னையே\nஊரும் குறை சொல்லலாமா\n\nM: காலம் மாறும் கலக்கம் ஏனம்மா\nஇரவில்லாமல் பகலும் ஏதம்மா\nநான் உன் பிள்ளை தானம்மா\n\nF: நானும் கண்ட கனவு நூறய்யா\nஎனது தாயும் நீங்கள் தானய்யா\nஇனி உன் துணை நானய்யா\n\nM: எனை சேர்ந்தது கொடி முல்லையே\nஇது போலே துணையும் இல்லையே\nஇனி நீ என் தோளில் பிள்ளையே\n\nM: நிலவே முகம் காட்டு\nஎனைப் பார்த்து ஒளி வீசு\n\nF: அணைத்தேன் உனையே\nஇது தாய் மடியே\n\nM: சுமை போட்டு பேசும் ஊரென்றால்\nமனம் தவித்திடும் மானே\nஇமை நீரும் கண்ணின் நீரென்றால்\nதினம் குடிப்பவன் நானே\n\nF: மாலையோடு நடக்கும் தேரைய்யா\nநடக்கும் போது வணங்கும் ஊரைய்யா\nஉன்னை மீற யாரைய்யா\n\nM: மாமன் தோளில் சாய்ந்த முல்லையே\nமயங்கி மயங்கி பேசும் கிள்ளையே\nநீ என் வாழ்வின் எல்லையே\n\nF: இதை மீறிய தவம் இல்லையே\nஇனி எந்தக் குறையுமில்லையே\nதினம் தீரும் தீரும் தொல்லையே\nநிலவே முகம் காட்டு\nஎனைப் பார்த்து ஒளி வீசு\nஅலை போல் சுதி மீட்டு\nஇனிதான மொழி பேசு\n\nM: இளம் பூங்கொடியே\nஇது தாய் மடியே\nநிலவே முகம் காட்டு\nஎனைப் பார்த்து ஒளி வீசு"
  },
  {
    "title": "Oru Naalum",
    "artist": "S.P. Balasubrahmanyam, S. Janaki",
    "film": "Ejamaan",
    "composer": "Ilaiyaraaja",
    "lyricist": "Vaali",
    "language": "Tamil",
    "year": "1993",
    "decade": "1990s",
    "raga": "Sindhubhairavi",
    "originalLyrics": "குழு: கங்கண கணவென\nகிண்கிணி மணிகளும் ஒலிக்க ஒலிக்க\nஎங்கெங்கிலும் மங்களம் மங்களம் எனும் மொழி முழங்க முழங்க\nஒரு சுயம்வரம் நடக்கின்றதே\nஇது சுகம் தரும் சுயம்வரமே\n\nF: ஒரு நாளும் உனை மறவாத\nஇனிதான வரம் வேண்டும்\nஉறவாலும் உடல் உயிராலும்\nபிரியாத வரம் வேண்டும்\n\nF: ஒரு நாளும் உனை மறவாத\nஇனிதான வரம் வேண்டும்\nஉறவாலும் உடல் உயிராலும்\nபிரியாத வரம் வேண்டும்\n\nF: விழியோடு இமை போலே\nவிலகாத நிலை வேண்டும்\nஎனையாளும் எஜமானே\nஎனையாளும் எஜமானே\nஎனையாளும் எஜமானே\nஎனையாளும் எஜமானே\n\nM: ஒரு நாளும் உனை மறவாத\nஇனிதான வரம் வேண்டும்\nஉறவாலும் உடல் உயிராலும்\nபிரியாத வரம் வேண்டும்\n\nகுழு: தனனனனனா தனனனனனா தனனனனனா தனனனனனானானானானா\n\nF: சுட்டுவிரல் நீ காட்டு சொன்னபடி ஆடுவேன்\nஉன்னடிமை நான் என்று கையெழுத்துப் போடுவேன்\n\nM: உன்னுதிரம் போலே நான் பொன்னுடலில் ஓடுவேன்\nஉன்னுடலில் நான் ஓடி உள் அழகைத் தேடுவேன்\n\nF: தோகை கொண்டு நின்றாடும் தேன்கரும்பு தேகம்\nM: முந்தி வரும் தேன் வாங்கிப் பந்தி வைக்கும் நேரம்\n\nF: அம்புகள் பட்டு நரம்புகள் சுட்டு\nவம்புகள் என்ன வரம்புகள் விட்டு\n\nM: ஒரு நாளும் உனை மறவாத\nஇனிதான வரம் வேண்டும்\nஉறவாலும் உடல் உயிராலும்\nபிரியாத வரம் வேண்டும்\n\nM: விழியோடு இமை போலே\nவிலகாத நிலை வேண்டும்\nஇணையான இளமானே\nதுணையான இளமானே\nஇணையான இளமானே\nதுணையான இளமானே\n\nF: ஒரு நாளும் உனை மறவாத\nஇனிதான வரம் வேண்டும்\nஉறவாலும் உடல் உயிராலும்\nபிரியாத வரம் வேண்டும்\n\nM: கட்டில் இடும் சூட்டோடு\nதொட்டில் கட்டு அன்னமே\nமுல்லைக் கொடி தரும் அந்தப்\nபிள்ளைக் கனி வேண்டுமே\n\nF: உன்னை ஒரு சேய்போலே\nஎன் மடியில் தாங்கவா\nஎன்னுடைய தாலாட்டில்\nகண்மயங்கித் தூங்கவா\n\nM: ஆரீராரோ நீ பாட\nஆசை உண்டு மானே\nF: ஆறு ஏழு கேட்டாலும்\nபெற்றெடுப்பேன் நானே\n\nM: முத்தினம் வரும் முத்து தினம் என்று\nசித்திரம் வரும் விசித்திரம் என்று\n\nF: ஒரு நாளும் உனை மறவாத இனிதான வரம் வேண்டும்\nM: உறவாலும் உடல் உயிராலும் பிரியாத வரம் வேண்டும்\n\nF: விழியோடு இமை போலே விலகாத நிலை வேண்டும்\nM: இணையான இளமானே துணையான இளமானே\nF: ஓ எனையாளும் எஜமானே\nM: எனையாளும் எஜமானே"
  },
  {
    "title": "Aalappol Velappol",
    "artist": "S.P. Balasubrahmanyam, K.S. Chithra, Malaysia Vasudevan",
    "film": "Ejamaan",
    "composer": "Ilaiyaraaja",
    "lyricist": "Vaali",
    "language": "Tamil",
    "year": "1993",
    "decade": "1990s",
    "raga": "Sankarabharanam",
    "originalLyrics": "F: ஆலப்போல் வேலப் போல்\nஆலம் விழுது போல்\nமாமன் நெஞ்சில் நான் இருப்பேனே\nநாலப்போல் ரெண்ட போல்\nநாளும் பொழுதுப் போல்\nநானும் அங்கு நின்றிருப்பேனே.\n\nF: பதில் கேளு அடி கண்ணம்மா…ஆ..ஆ...\nநல்ல நாளு கொஞ்சம் சொல்லம்மா\nஎன்னம்மா கண்ணம்மா ஹோய்.\n\nF: ஆலப்போல் வேலப் போல்\nஆலம் விழுது போல்\nமாமன் நெஞ்சில் நான் இருப்பேனே.\n\nChorus: தும்தும் தும்தும் தும்தும் தும்தும்\nதும் தும்தும் தும்தும் தும்தும்தும்துதா\nதும் தும்தும் தும்தும்தும்துதா.\n\nF: எம்மனசு மாமனுக்கு\nபத்திரமா கொண்டு செல்லு\nஇன்னும் என்ன வேணுமுன்னு\nஉத்தரவு போடச் சொல்லு.\n\nChorus: ஓ…ஓ…ஓ…ஓ…ஓ…ஓ…ஓ…ஒ…ஓ…ஒ….\n\nM: கொத்து மஞ்சள் தான் அரைச்சி\nநித்தமும் நீராடச் சொல்லு\nமீனாட்சிக் குங்குமத்த...\nநெத்தியில சூடச் சொல்லு.\n\nF: சொன்னத நானும் கேட்குறேன்\nசொர்ணமே அங்கபோய் கூறிடு.\n\nM: அஞ்சல மால போடுறேன்\nஅன்னத்தின் காதுல ஓதிடு.\n\nF: மாமன் நெனைப்புத்தான்\nமாசக்கணக்கிலே\nபாடா படுத்துதென்னையே\nபுது பூவா வெடிச்ச தென்னையே.\n\nM: ஆலப்போல் வேலப் போல்\nஆலம் விழுது போல்\nஆசைநெஞ்சில் நான் இருப்பேனே.\n\nF: நாலப்போல் ரெண்ட போல\nநாளும் பொழுதுப் போல்\nநானும் அங்கு நின்று இருப்பேனே.\n\nM: வேலங்குச்சி நான் வளச்சி\nவில்லுவண்டி செய்ஞ்சு தாறேன்\nவண்டியிலே வஞ்சி வந்தா\nவளச்சி கட்டி கொஞ்ச வார்றேன்.\n\nF: ஆலங்குச்சி நான் வளச்சி\nபல்லக்கொன்னு செய்ஞ்சுதாறேன்\nபல்லக்குல மாமன் வந்தா\nபகல் முடிஞ்சி கொஞ்ச வாறேன்.\n\nM: வட்டமாய் காயும் வெண்ணிலா\nகொல்லுதே கொல்லுதே ராத்திரி.\n\nF: கட்டிலில் போடும் பாயும் தான்\nகுத்துதே குத்துஊசி மாதிரி.\n\nM: ஊரும் உறங்கட்டும்\nஓசை அடங்கட்டும்\nகாத்தா பறந்து வருவவேன்\nபுதுபாட்டா படிச்சி தருவேன்.\n\nF: ஆலப்போல் வேலப் போல்\nஆலம் விழுது போல்\nமாமன் நெஞ்சில் நான் இருப்பேனே\nநாலப்போல் ரெண்ட போல்\nநாளும் பொழுதுப் போல்\nநானும் அங்கு நின்றிருப்பேனே.\n\nM: பதில் கேளு அடி கண்ணம்மா...ஆ...\nநல்ல நாளு கொஞ்சம் சொல்லம்மா\nஎன்னம்மா கண்ணம்மா ஹோய்.\n\nM: ஆலப்போல் வேலப் போல்\nஆலம் விழுது போல்\nஆசைநெஞ்சில் நான் இருப்பேனே.\n\nF: நாலப் போல் ரெண்ட போல\nநாளும் பொழுதுப் போல்\nநானும் அங்கு நின்று இருப்பேனே."
  },
  {
    "title": "Adi Raakumuthu",
    "artist": "S.P. Balasubrahmanyam",
    "film": "Ejamaan",
    "composer": "Ilaiyaraaja",
    "lyricist": "Vaali",
    "language": "Tamil",
    "year": "1993",
    "decade": "1990s",
    "originalLyrics": "M: அடி ராக்குமுத்து ராக்கு\nபுது ராக்குடியை சூட்டு\nவளை காப்பு தங்க காப்பு\nஇவ கை பிடிச்சு பூட்டு\nM: அட வேலாண்டி பால்பாண்டி\nவேட்டிய கட்டுங்கடா\nஅட மாயாண்டி முனியாண்டி\nமத்தளம் கொட்டுங்கடா\nM: கிளி மூக்கு முத்தம்மா\nஎன் வாக்கு சுத்தம்மா\nவானவராயனுக்கும் ராணிக்கும்\nவாரிசு வந்தாச்சு\nF: அடி ராக்குமுத்து ராக்கு\nபுது ராக்குடியை சூட்டு\n\nM: வான்சுமந்த வான்சுமந்த வெண்ணிலவ வெண்ணிலவ\nதான்சுமந்த தான்சுமந்த பெண்நிலவே பெண்நிலவே\nF: மூணு மாசம் ஆன பின்னே\nமுத்துவரும் முத்துவரும்\nChorus: பூர்வஜென்மம் சேர்த்து வச்ச\nசொத்துவரும் சொத்துவரும்\nM: வெள்ளிமணி தொட்டில் ஒண்ணு\nவிட்டத்தின் மேலே மாட்டிடனும்\nதங்கமணி கண்ணுறங்க\nதாலேலோ பாடி ஆட்டிடனும்\nChorus: அடி வாடி ரங்கம்மா\nதெரு கோடி அங்கம்மா\nவானவராயருக்கும் ராணிக்கும்\nவாரிசு வந்தாச்சு\nM: அடி ராக்குமுத்து ராக்கு\nபுது ராக்குடியை சூட்டு\n\nF: ஏழு சட்டி மார்கழிக்கும்\nபொங்கவச்சி பொங்கவச்சி\nமாவிளக்கும் பூவிளக்கும்\nஏற்றிடனும் ஏற்றிடனும்\nM: வாரிசு ஒண்ணு தந்தற்கு\nநன்றி சொல்லி நன்றி சொல்லி\nஏழைக்கெல்லாம் கூழு காய்ச்சி\nஊத்திடனும் ஊத்திடனும்\nM: அம்மன் அருள் இல்லையின்னா\nபெண்ணிங்கு தாயாய் ஆவதெங்கே\nபிள்ளை செல்வம் இல்லையென்ற\nபேச்சுக்கள் பொய்யாய் போனதிங்கே\nChorus: ஊரில் எல்லாரும்\nஒண்ணு சேரும் இந்நேரம்\nவானவராயருக்கும் ராணிக்கும்\nவாரிசு வந்தாச்சு\nM: அடி ராக்குமுத்து ராக்கு\nபுது ராக்குடியை சூட்டு\n\nChorus: அட வேலாண்டி பால்பாண்டி\nவேட்டிய கட்டுங்கடா\nஅட மாயாண்டி முனியாண்டி\nமத்தளம் கொட்டுங்கடா\nF: கிளி மூக்கு முத்தம்மா\nஅவர் வாக்கு சுத்தம்மா\nவானவராயருக்கும் ராணிக்கும்\nவாரிசு வந்தாச்சு\nM: அடி ராக்குமுத்து ராக்கு\nபுது ராக்குடியை சூட்டு\nChorus: அடி ராக்குமுத்து ராக்கு\nராக்குடியை சூட்டு\nகாப்பு தங்க காப்பு\nகை பிடிச்சு பூட்டு"
  },
  {
    "title": "Yeh Aatha",
    "artist": "S. P. Balasubrahmanyam",
    "film": "Payanangal Mudivathillai",
    "composer": "Ilaiyaraaja",
    "lyricist": "Gangai Amaran",
    "language": "Tamil",
    "year": "1982",
    "decade": "1980s",
    "originalLyrics": "ஏய்… ஆத்தா ஆத்தோரமா வாரியா\nநான் பார்த்தா பார்க்காமலே போறியா\nஅடி… ஏய் ஆத்தா ஆத்தோரமா வாரியா\nநான் பார்த்தா பார்க்காமலே போறியா\nஅட அக்கம் பக்கம் யாருமில்லே\nஅள்ளிக்கலாம் வா புள்ளே\n\nஏய்… ஆத்தா ஆத்தோரமா வாரியா\nநான் பார்த்தா பார்க்காமலே போறியா\n\nஆவாரம் பூவாக அள்ளாம துள்ளாம\nஅணைக்கத் துடிச்சிருக்கேன்\nஅச்சாரம் போட்டாச்சு அஞ்சாறு நாளாச்சு\nதனிச்சு தவிச்சிருக்கேன்\n\nதவிச்ச மனசுக்குத் தண்ணி தர வேண்டாமா\nதளும்பும் நெனப்புக்கு அள்ளிக்கிறேன் நீ வாம்மா\nமாருல குளிருது சேத்தென்ன அணைச்சா\nதீருமடி குளிரும் கட்டிப்பிடிச்சிக்க\n\nஏய்… ஆத்தா ஆத்தோரமா வாரியா\nநான் பார்த்தா பார்க்காமலே போறியா\nஅட அக்கம் பக்கம் யாருமில்லே\nஅள்ளிக்கலாம் வா புள்ளே\n\nநான் போறேன் முன்னால நீ வாடி பின்னாலே\nநாயக்கர் தோட்டத்துக்கு\nபேசாதே கண்ணால என்னாடி அம்மாலே\nவாடுற வாட்டத்துக்கு\n\nசிரிச்ச சிரிப்பில சில்லரையும் செதருது\nசெவந்த மொகங்கண்டு எம்மனசு பதறுது\nபவழ வாயில தெரியுற அழகப்\nபாத்ததுமே மனசும் பட்டுத் துடிக்குது\n\nஏய்… ஆத்தா ஆத்தோரமா வாரியா\nநான் பார்த்தா பார்க்காமலே போறியா\nஅட அக்கம் பக்கம் யாருமில்லே\nஅள்ளிக்கலாம் வா புள்ளே\n\nஏய்… ஆத்தா ஆத்தோரமா வாரியா\nநான் பார்த்தா பார்க்காமலே போறியா."
  }
];

export async function preseedDatabase(): Promise<void> {
    try {
        await bulkSaveSongs(exampleSongs);
        console.log('Pre-seeding complete.');
    } catch (err) {
        console.error("Failed to pre-seed database:", err);
    }
}
