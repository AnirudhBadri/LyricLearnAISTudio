
const API_KEY = process.env.API_KEY;

if (!API_KEY) {
  throw new Error("API_KEY environment variable not set.");
}

/**
 * Calls the Gemini API using fetch, ensuring cross-browser compatibility.
 * This avoids ReadableStream issues seen in some browsers with the SDK.
 * @param model The model to use (e.g., 'gemini-2.5-flash').
 * @param params The parameters for the content generation request.
 * @returns A promise that resolves to an object compatible with the original SDK response.
 */
async function generateContentFetch(model: string, params: { contents: string, config?: any }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`;
    
    const payload: any = {
      contents: [{ parts: [{ text: params.contents }] }]
    };

    if (params.config?.tools) {
        payload.tools = params.config.tools;
    }
    
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload)
    });

    if (!res.ok) {
        const errorBody = await res.json().catch(() => ({ 
            error: { 
                message: `HTTP error! status: ${res.status}`, 
                status: res.status === 429 ? 'RESOURCE_EXHAUSTED' : 'UNKNOWN' 
            } 
        }));
        
        // The error message will be inspected by callGeminiWithRetry.
        // We stringify the JSON to pass detailed error info through the Error's message property.
        const error: any = new Error(JSON.stringify(errorBody.error || errorBody));
        throw error;
    }

    const data = await res.json();
    
    if (!data.candidates || data.candidates.length === 0) {
        if (data.promptFeedback?.blockReason) {
            const reason = data.promptFeedback.blockReason;
            const safetyRatings = data.promptFeedback.safetyRatings?.map((r: any) => `${r.category}: ${r.probability}`).join(', ');
            throw new Error(`Request was blocked due to ${reason}. Safety ratings: ${safetyRatings || 'N/A'}`);
        }
        console.error("Invalid response from API: No candidates returned", data);
        throw new Error("Received an invalid response from the AI (no candidates).");
    }

    const text = data.candidates[0].content.parts.map((p: any) => p.text).join('');

    return {
        ...data,
        text: text.trim(),
    };
}


// Generic wrapper with retry logic for Gemini API calls
async function callGeminiWithRetry(apiCall: () => Promise<any>): Promise<any> {
    const maxRetries = 3;
    let attempt = 0;
    let delay = 1000; // start with 1 second

    while (attempt < maxRetries) {
        try {
            return await apiCall();
        } catch (error: any) {
            attempt++;
            const errorMessage = (error?.message || '').toString();
            const isRateLimitError = errorMessage.includes("RESOURCE_EXHAUSTED") || errorMessage.includes("quota") || errorMessage.includes("429");

            if (isRateLimitError && attempt < maxRetries) {
                console.warn(`Gemini API call failed with rate limit error (Attempt ${attempt}/${maxRetries}). Retrying in ${delay / 1000}s...`);
                await new Promise(resolve => setTimeout(resolve, delay));
                delay *= 2; // Exponential backoff
            } else {
                console.error(`Gemini API call failed on attempt ${attempt}:`, error.message);
                if (isRateLimitError) {
                    throw new Error("The service is busy due to high traffic. Please wait a moment and try again.");
                }

                // Attempt to parse the error message for a cleaner output
                try {
                    const parsedError = JSON.parse(error.message);
                    if (parsedError.message) {
                        throw new Error(`API Error: ${parsedError.message}`);
                    }
                } catch (e) {
                    // It wasn't a JSON string, fall through to re-throw original.
                }

                throw error;
            }
        }
    }
    // This should not be reached if the loop is exited correctly, but is a failsafe.
    throw new Error("Max retries reached for Gemini API call. The service may be unavailable.");
}


export type SongInfo = {
  title: string;
  artist: string;
  film?: string;
  composer?: string;
  lyricist?: string;
  scale?: string;
  raga?: string;
  language?: string;
  year?: string;
  decade?: string;
};

export type FilmInfo = {
  film: string;
  year: string;
  language: string;
};

export type TranslationLine = {
  transliterated: string;
  translated: string;
};

export async function getSongInfoFromLyrics(lyricSnippet: string): Promise<SongInfo[]> {
  if (!lyricSnippet.trim()) {
    throw new Error("Lyric snippet cannot be empty.");
  }
  
  const prompt = `
    You are a highly accurate music identification engine. Your most important task is to identify songs that BEGIN WITH the provided lyric snippet. The user has provided at least the first two words.

    Lyric Snippet: "${lyricSnippet}"

    **CRITICAL INSTRUCTIONS:**

    1.  **THE "STARTS WITH" RULE IS ABSOLUTE:**
        *   Your search is strictly limited to finding songs where the lyrics **begin with** the provided snippet. This is the most critical instruction.
        *   You MUST NOT return songs where the snippet appears in the middle or end of the lyrics. No exceptions.
        *   The user's input may be misspelled or a phonetic approximation. You should account for this, but **only for songs that start with that phonetic sound.**
        *   **CRITICAL EXAMPLE:** A user searching for "nee enge" MUST find the song "Nee Enge En Anbe" because it starts with those words. However, a search for "en anbe" MUST NOT return that song.

    2.  **ABSOLUTE ACCURACY - NO GUESSING:**
        *   For every potential match, you **MUST** use web search to rigorously verify every single piece of metadata from multiple reputable sources (e.g., official music databases, soundtrack listings).
        *   If you cannot verify a piece of information (e.g., composer, raga), omit that key entirely. **DO NOT HALLUCINATE OR GUESS data.** Accuracy is paramount.

    3.  **METADATA REQUIREMENTS:** For each song, find the following if available:
        *   'title'
        *   'artist' (Singers, separated by comma if multiple)
        *   'film' (The movie or album name)
        *   'composer'
        *   'lyricist'
        *   'language' (e.g., Tamil, Hindi, Telugu)
        *   'year'
        *   'raga'
        *   'scale'

    4.  **COMPREHENSIVE SEARCH:**
        *   Perform a comprehensive and rigorous search. Do not miss obvious or iconic songs that match the starting lyrics.
        *   Return all relevant matches you find and can verify.

    5.  **OUTPUT FORMAT:**
        *   The final output must be a valid JSON array of song objects. The entire response text should be ONLY this JSON array.
        *   Each object must follow the structure defined in the METADATA REQUIREMENTS.
        *   If no verifiable songs are found, return an empty array [].
  `;

  const geminiCall = () => generateContentFetch('gemini-2.5-flash', {
    contents: prompt,
    config: {
        tools: [{ googleSearch: {} }],
    },
  });

  const response = await callGeminiWithRetry(geminiCall);
  let jsonText = response.text.trim();

  // Clean the response to ensure it's valid JSON
  if (jsonText.startsWith('```json')) {
    jsonText = jsonText.substring(7);
  }
  if (jsonText.endsWith('```')) {
    jsonText = jsonText.substring(0, jsonText.length - 3);
  }
  
  try {
    const result = JSON.parse(jsonText);
    return result as SongInfo[];
  } catch (e) {
    console.error("Failed to parse JSON response:", jsonText);
    throw new Error("Received an invalid response from the AI. Please try again.");
  }
}

export async function getFilmsByName(filmQuery: string): Promise<FilmInfo[]> {
    if (!filmQuery.trim()) {
        throw new Error("Film name cannot be empty.");
    }
    
    const prompt = `
      You are a highly accurate film database. Your task is to find films that start with a given search query.

      Search Query: "${filmQuery}"

      **CRITICAL INSTRUCTIONS:**
      1.  **"STARTS WITH" RULE IS ABSOLUTE:** Your primary task is to find films where the title **BEGINS WITH** the provided search query. Account for minor spelling or phonetic variations, but only for titles that start with that sound.
      2.  **COMPREHENSIVE SEARCH:** Use web search to find all relevant films that match the "starts with" criteria across different languages and decades.
      3.  **ABSOLUTE ACCURACY - NO GUESSING:**
          *   For every potential match, you **MUST** use web search to rigorously verify the film's title, year of release, and primary language.
          *   If you cannot verify all three pieces of information, do not include the film.
      4.  **METADATA REQUIREMENTS:** For each film, provide:
          *   'film' (The full, correct title of the film)
          *   'year' (The year of release)
          *   'language' (The primary language of the film)
      5.  **OUTPUT FORMAT:**
          *   The final output must be a valid JSON array of film objects. The entire response text should be ONLY this JSON array.
          *   Each object must follow the structure defined in the METADATA REQUIREMENTS.
          *   If no verifiable films are found that start with the query, return an empty array [].
    `;

    const geminiCall = () => generateContentFetch('gemini-2.5-flash', {
        contents: prompt,
        config: {
            tools: [{ googleSearch: {} }],
        },
    });

    const response = await callGeminiWithRetry(geminiCall);
    let jsonText = response.text.trim();

    if (jsonText.startsWith('```json')) {
        jsonText = jsonText.substring(7);
    }
    if (jsonText.endsWith('```')) {
        jsonText = jsonText.substring(0, jsonText.length - 3);
    }

    try {
        const result = JSON.parse(jsonText);
        return result as FilmInfo[];
    } catch (e) {
        console.error("Failed to parse JSON response from film search:", jsonText);
        throw new Error("Received an invalid response from the AI. Please try again.");
    }
}

export async function getSongsFromFilm(filmName: string): Promise<SongInfo[]> {
    if (!filmName.trim()) {
        throw new Error("Film name cannot be empty.");
    }
    
    const prompt = `
      You are a highly accurate music archivist. Your task is to find all the songs from a specific film.

      Film Name: "${filmName}"

      **CRITICAL INSTRUCTIONS:**
      1.  **IDENTIFY THE FILM:** Use web search to correctly identify the film the user is asking for. Consider the possibility of remakes or films with similar titles and use context (like common languages or years if implied) to find the correct one.
      2.  **FIND ALL SONGS:** Locate the complete, official soundtrack listing for the identified film.
      3.  **ABSOLUTE ACCURACY - NO GUESSING:**
          *   For every song in the soundtrack, you **MUST** use web search to rigorously verify every single piece of metadata from multiple reputable sources.
          *   If you cannot verify a piece of information (e.g., composer), omit that key entirely. **DO NOT HALLUCINATE OR GUESS data.** Accuracy is paramount.
      4.  **METADATA REQUIREMENTS:** For each song, find the following if available:
          *   'title'
          *   'artist' (Singers, separated by comma if multiple)
          *   'film' (The movie name)
          *   'composer'
          *   'lyricist'
          *   'language'
          *   'year'
      5.  **OUTPUT FORMAT:**
          *   The final output must be a valid JSON array of song objects. The entire response text should be ONLY this JSON array.
          *   Each object must follow the structure defined in the METADATA REQUIREMENTS.
          *   If the film cannot be found or has no songs, return an empty array [].
    `;

    const geminiCall = () => generateContentFetch('gemini-2.5-flash', {
        contents: prompt,
        config: {
            tools: [{ googleSearch: {} }],
        },
    });

    const response = await callGeminiWithRetry(geminiCall);
    let jsonText = response.text.trim();

    if (jsonText.startsWith('```json')) {
        jsonText = jsonText.substring(7);
    }
    if (jsonText.endsWith('```')) {
        jsonText = jsonText.substring(0, jsonText.length - 3);
    }

    try {
        const result = JSON.parse(jsonText);
        return result as SongInfo[];
    } catch (e) {
        console.error("Failed to parse JSON response from film search:", jsonText);
        throw new Error("Received an invalid response from the AI. Please try again.");
    }
}


export async function getOriginalLyrics(song: SongInfo): Promise<string> {
    const prompt = `
        You are a music archivist. Your task is to provide the full, accurate original lyrics for the following song.

        **Song Details:**
        *   Title: ${song.title}
        *   Artist(s): ${song.artist}
        *   Film/Album: ${song.film || 'N/A'}
        *   Language: ${song.language || 'N/A'}
        *   Year: ${song.year || 'N/A'}

        **CRITICAL INSTRUCTIONS:**
        1.  **VERIFY THE SONG:** Use a web search to find the exact song. The most important fields are the **Title** and **Artist(s)**. Use other fields like Film, Language, and Year as additional context to help confirm the correct song, but prioritize Title and Artist. The provided details may be incomplete, but you must find the song.
        2.  **ACCURATE LYRICS:** Provide the complete and accurate lyrics in the original language script.
        3.  **FORMATTING:**
            *   Do not include the song title or any other headings in your output. Just the lyrics.
            *   Use line breaks to separate verses and stanzas naturally.
            *   For duets or songs with multiple singers, label the start of a singer's part, but ONLY the first line of a continuous block. For example:
                (M): La la la
                La la la la
                (F): Dee dee dee
                Dee dee dee dee
            *   Do not label every single line.
        4.  **NO TRANSLATIONS/TRANSLITERATIONS:** The output must ONLY be the lyrics in their original script. If you cannot find the lyrics, respond with the single phrase: "LYRICS_NOT_FOUND".
    `;
    
    const geminiCall = () => generateContentFetch('gemini-2.5-flash', {
        contents: prompt,
        config: {
            tools: [{ googleSearch: {} }],
        }
    });

    const response = await callGeminiWithRetry(geminiCall);
    const lyrics = response.text.trim();

    if (lyrics === 'LYRICS_NOT_FOUND') {
        throw new Error('Could not find the lyrics for this song. It may be an instrumental or the lyrics are not available.');
    }

    return lyrics;
}

export async function generateTransliteration(lyrics: string, language: string, detailed: boolean): Promise<string> {
    const detailedPrompt = `
        You are an expert linguist specializing in phonetics, particularly for languages from the Indian subcontinent. Your task is to process a block of song lyrics written in ${language}.

        **Provided Lyrics:**
        ---
        ${lyrics}
        ---

        **CRITICAL INSTRUCTIONS:**

        Your goal is to create a "Detailed Diction" version of these lyrics. This is a sound-based transliteration designed for singers who want precise pronunciation.

        1.  **TRANSLITERATE (Detailed Phonetics):**
            *   Convert the original script into English letters based on how it SOUNDS, using specific capitalization rules to differentiate similar-sounding consonants.
            *   **Retroflex vs. Dental Consonants are CRITICAL.**
            *   Use **UPPERCASE** for retroflex consonants and **lowercase** for dental consonants.
                *   Retroflex 'T' (ட, ट, ಟ): e.g., 'paTTam'
                *   Dental 't' (த, त, ತ): e.g., 'paatham'
                *   Retroflex 'D' (ட, ड, ಡ): e.g., 'DanDora'
                *   Dental 'd' (த, द, ದ): e.g., 'dhanam'
                *   Retroflex 'N' (ண, ण, ಣ): e.g., 'maNi'
                *   Dental 'n' (ந, न, ನ): e.g., 'nadi'
            *   **Lateral Approximants:**
                *   Use **UPPERCASE 'L'** for the retroflex 'L' sound (ள, ळ, ಳ). Example: 'maLai' (rain in Tamil).
                *   Use **lowercase 'l'** for the regular 'l' sound (ல, ल, ಲ). Example: 'lathA'.
            *   **Aspirated Consonants:** Represent aspiration with an 'h' (e.g., 'kh', 'gh', 'ch', 'jh', 'th', 'dh', 'ph', 'bh').
            *   **Vowels:** Use standard English vowel representations (a, aa, i, ee, u, oo, e, ai, o, au).

        2.  **PRESERVE SINGER LABELS:** If a line in the original lyrics starts with a singer label (e.g., (M):, F:), the corresponding transliterated line MUST also start with the exact same label.

        3.  **OUTPUT FORMATTING (This is very important):**
            *   Process the lyrics line by line.
            *   For each line of the original lyrics, you must produce a single line of output: the "Detailed Diction" transliteration.
            *   Maintain the original stanza structure and line breaks.
            *   Do not add any other text, explanations, or translations.

        **EXAMPLE (from user request):**
        *   A line like "தங்காளி சுழிதந்தே" (approximating Kannada in Tamil script)
        *   **CORRECT DETAILED OUTPUT:** "tangaLi suLidante"

        Now, process the provided lyrics following these instructions exactly.
    `;

    const simplePrompt = `
        You are an expert linguist specializing in phonetics. Your task is to process a block of song lyrics written in ${language}.

        **Provided Lyrics:**
        ---
        ${lyrics}
        ---

        **CRITICAL INSTRUCTIONS:**

        Your goal is to create a "Readable English" version of these lyrics. This is a sound-based transliteration.

        1.  **TRANSLITERATE (Sound, Not Spelling):**
            *   Convert the original script into English letters based on how it SOUNDS. This should be intuitive for a native English speaker to pronounce. It is NOT a direct, letter-for-letter transliteration.
            *   Example (Tamil): "நண்பன்" should be "Nanban" (how it sounds), not "Nanpan" (literal).
            *   Example (Hindi): "नमस्ते" should be "Namaste" (how it sounds), not "Namastee".
        
        2.  **PRESERVE SINGER LABELS:** If a line in the original lyrics starts with a singer label (e.g., (M):, F:, Chorus:), the corresponding transliterated line MUST also start with the exact same label.

        3.  **OUTPUT FORMATTING (This is very important):**
            *   Process the lyrics line by line.
            *   For each line of the original lyrics, you must produce a single line of output: the "Readable English" (sound-based transliteration).
            *   Maintain the original stanza structure and line breaks. If there's an empty line in the original, there should be an empty line in the output.
            *   Do not add any other text, explanations, or translations.

        **EXAMPLE OUTPUT for a two-line input:**
        ---
        (M): Nilaave Vaa
        Sellathey Vaa
        ---

        Now, process the provided lyrics following these instructions exactly.
    `;
    
    const geminiCall = () => generateContentFetch('gemini-2.5-flash', {
        contents: detailed ? detailedPrompt : simplePrompt
    });

    const response = await callGeminiWithRetry(geminiCall);
    return response.text.trim();
}

export async function generateTranslation(originalLyrics: string, transliteratedLyrics: string, language: string): Promise<string> {
    const prompt = `
        You are an expert linguist and translator. You will be provided with song lyrics in their original ${language} script, along with a phonetic English transliteration. Your task is to provide a clear and natural-sounding English translation of the meaning.

        **Original Lyrics (${language}):**
        ---
        ${originalLyrics}
        ---

        **Transliterated Lyrics (English Phonetics):**
        ---
        ${transliteratedLyrics}
        ---

        **CRITICAL INSTRUCTIONS:**

        1.  **TRANSLATE (Meaning):**
            *   Provide a simple, clear, and natural-sounding English translation of each line's meaning.
            *   Avoid overly literal or poetic translations that are hard to understand. The goal is comprehension.
            *   Use the original script as the primary source of truth and the transliteration as a guide for context.

        2.  **OUTPUT FORMATTING (This is very important):**
            *   Process the lyrics line by line.
            *   For each line of the original lyrics, produce a single line of output: the simple English translation.
            *   Maintain the original stanza structure and line breaks. If there's an empty line in the source, there should be an empty line in the output.
            *   Do not include the transliteration or any other text in your final output. Just the translation.

        **EXAMPLE OUTPUT for a two-line input:**
        ---
        Oh moon, come here
        Don't go, come here
        ---

        Now, process the provided lyrics following these instructions exactly.
    `;
    
    const geminiCall = () => generateContentFetch('gemini-2.5-flash', {
        contents: prompt
    });

    const response = await callGeminiWithRetry(geminiCall);
    return response.text.trim();
}
