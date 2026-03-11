
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { getSongInfoFromLyrics, getSongsFromFilm, getOriginalLyrics, generateTransliteration, generateTranslation, SongInfo, FilmInfo, getFilmsByName } from './services/geminiService';
import { SongData, getSongByTitleAndArtist, saveSong, countSongs, preseedDatabase } from './services/dbService';
import { MusicNoteIcon, SparklesIcon, ErrorIcon, ArrowLeftIcon, FilmIcon, CopyIcon, CheckIcon, DownloadIcon, QuoteIcon, LanguagesIcon, LayoutListIcon, ColumnsIcon, DialectIcon } from './components/icons';

type AppStep = 'SEARCH_INPUT' | 'CHOOSE_FILM' | 'CHOOSE_SONG' | 'SHOW_LYRICS';
type SearchType = 'LYRICS' | 'FILM';

const App: React.FC = () => {
  const [searchInput, setSearchInput] = useState<string>('');
  const [searchType, setSearchType] = useState<SearchType>('LYRICS');
  const [filmMatches, setFilmMatches] = useState<FilmInfo[]>([]);
  const [songMatches, setSongMatches] = useState<SongData[]>([]);
  const [selectedSong, setSelectedSong] = useState<SongData | null>(null);
  const [originalLyrics, setOriginalLyrics] = useState<string>('');
  const [interleavedLyrics, setInterleavedLyrics] = useState<string>('');
  const [transliteratedLyrics, setTransliteratedLyrics] = useState<string>('');
  const [translation, setTranslation] = useState<string>('');
  const [translatedInterleavedLyrics, setTranslatedInterleavedLyrics] = useState<string>('');
  const [appStep, setAppStep] = useState<AppStep>('SEARCH_INPUT');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const [error, setError] = useState<string>('');
  
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [isInterleavedCopied, setIsInterleavedCopied] = useState<boolean>(false);
  const [isTransliteratedCopied, setIsTransliteratedCopied] = useState<boolean>(false);
  const [isTranslatedInterleavedCopied, setIsTranslatedInterleavedCopied] = useState<boolean>(false);
  const [isSideBySideCopied, setIsSideBySideCopied] = useState<boolean>(false);
  const [detailedDiction, setDetailedDiction] = useState<boolean>(false);

  const leftTranslationPanelRef = useRef<HTMLDivElement>(null);
  const rightTranslationPanelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isSyncingScroll = useRef(false);
  const transliterationGenerated = useRef(false);


  const isLyricsSearchInvalid = searchType === 'LYRICS' && searchInput.trim().length > 0 && searchInput.trim().split(/\s+/).length < 2;
  const isSearchDisabled = searchInput.trim() === '' || isLyricsSearchInvalid;

  useEffect(() => {
    const initDb = async () => {
      const songCount = await countSongs();
      if (songCount === 0) {
        console.log("Database is empty. Pre-seeding with example songs...");
        await preseedDatabase();
      }
    };
    initDb();
  }, []);

  useEffect(() => {
    if (appStep === 'SEARCH_INPUT') {
      searchInputRef.current?.focus();
    }
  }, [appStep]);

  const handleSearch = useCallback(async () => {
    if (isSearchDisabled || isLoading) return;
    setError('');
    setIsLoading(true);
    setSongMatches([]);
    setFilmMatches([]);

    try {
      if (searchType === 'LYRICS') {
        setLoadingMessage('Searching for songs...');
        const results = await getSongInfoFromLyrics(searchInput);
         if (results.length === 0) {
          setError('No songs found starting with those lyrics. Please check your spelling or try again.');
        } else {
          const songsWithData = results.map(song => ({ ...song }));
          setSongMatches(songsWithData);
          setAppStep('CHOOSE_SONG');
        }
      } else if (searchType === 'FILM') {
        setLoadingMessage('Searching for films...');
        const results = await getFilmsByName(searchInput);
        if (results.length === 0) {
          setError('No films found starting with that name. Please check the film title and try again.');
        } else {
          setFilmMatches(results);
          setAppStep('CHOOSE_FILM');
        }
      }
    } catch (err: any) {
      console.error('Search failed:', err);
      setError(err.message || 'An unexpected error occurred during the search.');
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  }, [searchInput, searchType, isLoading, isSearchDisabled]);

  const handleSelectFilm = useCallback(async (film: FilmInfo) => {
    setIsLoading(true);
    setLoadingMessage(`Finding songs for ${film.film}...`);
    setError('');
    setSongMatches([]);

    try {
        const results = await getSongsFromFilm(film.film);
        if (results.length === 0) {
            setError(`No songs found for ${film.film}. You can go back and try another film.`);
            setSongMatches([]);
        } else {
            setSongMatches(results);
        }
        setAppStep('CHOOSE_SONG');

    } catch (err: any) {
        console.error('Failed to get songs for film:', err);
        setError(err.message || `Could not fetch songs for ${film.film}.`);
    } finally {
        setIsLoading(false);
        setLoadingMessage('');
    }
  }, []);

  const handleSelectSong = useCallback(async (song: SongData) => {
    setIsLoading(true);
    setLoadingMessage('Fetching lyrics...');
    setError('');
    setSelectedSong(song);
    setInterleavedLyrics('');
    setTransliteratedLyrics('');
    setTranslation('');
    setTranslatedInterleavedLyrics('');
    transliterationGenerated.current = false;

    try {
      const storedSong = await getSongByTitleAndArtist(song.title, song.artist);
      if (storedSong && storedSong.originalLyrics) {
        setOriginalLyrics(storedSong.originalLyrics);
        setSelectedSong(storedSong);
      } else {
        const lyrics = await getOriginalLyrics(song);
        setOriginalLyrics(lyrics);
        
        const songToSave = { ...song, originalLyrics: lyrics };
        if (storedSong && storedSong.id) {
            songToSave.id = storedSong.id;
        }

        const savedSong = await saveSong(songToSave);
        setSelectedSong(savedSong);
      }
      setAppStep('SHOW_LYRICS');
    } catch (err: any) {
      console.error('Failed to get lyrics:', err);
      setError(err.message || 'Could not fetch lyrics for the selected song.');
      setAppStep('SHOW_LYRICS');
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  }, []);

  const handleGetTransliteration = useCallback(async () => {
    if (!selectedSong || !originalLyrics) return;
    setIsLoading(true);
    setLoadingMessage('Transliterating to English...');
    setError('');
    try {
      const transliterated = await generateTransliteration(originalLyrics, selectedSong.language || 'the original language', detailedDiction);
      setTransliteratedLyrics(transliterated);

      const originalLines = originalLyrics.split('\n');
      const transliteratedLines = transliterated.split('\n');
      
      let interleaved = '';
      const maxLines = Math.max(originalLines.length, transliteratedLines.length);

      for (let i = 0; i < maxLines; i++) {
          const ol = originalLines[i] || '';
          const tl = transliteratedLines[i] || '';

          if (ol.trim() === '' && tl.trim() === '') {
              interleaved += '\n';
          } else {
              if (ol.trim() !== '') {
                  interleaved += ol + '\n';
              }
              if (tl.trim() !== '') {
                  interleaved += tl + '\n\n';
              } else {
                  interleaved += '\n';
              }
          }
      }
      setInterleavedLyrics(interleaved.trim());
      setTranslation('');
      setTranslatedInterleavedLyrics('');
      transliterationGenerated.current = true;

    } catch (err: any)      {
      console.error('Transliteration failed:', err);
      setError(err.message || 'An unexpected error occurred during transliteration.');
    } finally {
      setIsLoading(false);
      setLoadingMessage('');
    }
  }, [selectedSong, originalLyrics, detailedDiction]);

  useEffect(() => {
    if (transliterationGenerated.current) {
        handleGetTransliteration();
    }
  }, [detailedDiction, handleGetTransliteration]);

  const handleGetTranslation = useCallback(async () => {
    if (!selectedSong || !originalLyrics || !transliteratedLyrics) return;
    setIsLoading(true);
    setLoadingMessage('Translating to English...');
    setError('');
    try {
        const translated = await generateTranslation(originalLyrics, transliteratedLyrics, selectedSong.language || 'the original language');
        setTranslation(translated);

        const transliteratedLines = transliteratedLyrics.split('\n');
        const translationLines = translated.split('\n');
        
        let combined = '';
        const maxLines = Math.max(transliteratedLines.length, translationLines.length);

        for (let i = 0; i < maxLines; i++) {
            const tlitLine = transliteratedLines[i] || '';
            const tranLine = translationLines[i] || '';

            if (tlitLine.trim() === '' && tranLine.trim() === '') {
                combined += '\n';
            } else if (tlitLine.trim() !== '') {
                combined += tlitLine + '\n';
                if (tranLine.trim() !== '') {
                    combined += `(${tranLine})\n\n`;
                } else {
                    combined += '\n';
                }
            }
        }
        setTranslatedInterleavedLyrics(combined.trim());
    } catch (err: any)      {
        console.error('Translation failed:', err);
        setError(err.message || 'An unexpected error occurred during translation.');
    } finally {
        setIsLoading(false);
        setLoadingMessage('');
    }
  }, [selectedSong, originalLyrics, transliteratedLyrics]);
  
  const handleCopyLyrics = useCallback((text: string, setCopied: React.Dispatch<React.SetStateAction<boolean>>) => {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(err => {
      console.error('Failed to copy lyrics:', err);
    });
  }, []);

  const handleDownloadLyrics = useCallback((content: string, filename: string) => {
    if (!content) return;
    // Prepend a UTF-8 Byte Order Mark (BOM) to ensure correct encoding on all devices
    const BOM = "\uFEFF";
    const blob = new Blob([BOM + content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, []);

  const generateFileHeader = (song: SongData | null): string => {
    if (!song) return '';
    const headerParts = [
      `Title: ${song.title}`,
      `Artist(s): ${song.artist}`,
    ];

    if (song.film) {
        let filmLine = `Film: ${song.film}`;
        if (song.year) {
            filmLine += ` (${song.year})`;
        }
        if (song.language) {
            filmLine += ` - ${song.language}`;
        }
        headerParts.push(filmLine);
    } else {
        if (song.year) headerParts.push(`Year: ${song.year}`);
        if (song.language) headerParts.push(`Language: ${song.language}`);
    }
    
    if (song.composer) headerParts.push(`Composer: ${song.composer}`);
    if (song.lyricist) headerParts.push(`Lyricist: ${song.lyricist}`);
    if (song.scale) headerParts.push(`Scale: ${song.scale}`);
    if (song.raga) headerParts.push(`Raga: ${song.raga}`);
    
    const separator = '='.repeat(40);
    return `${separator}\n${headerParts.join('\n')}\n${separator}\n\n`;
  };

  const handleDownloadEnglishLyrics = useCallback(() => {
    if (!translatedInterleavedLyrics || !selectedSong) return;
    const header = generateFileHeader(selectedSong);
    const fullContent = header + translatedInterleavedLyrics;
    handleDownloadLyrics(fullContent, `${selectedSong.title.replace(/\s+/g, '_')}_englishlyrics.txt`);
  }, [translatedInterleavedLyrics, selectedSong, handleDownloadLyrics]);

  const generateSideBySideContent = (transliterated: string, translated: string): string => {
    if (!transliterated || !translated) return '';

    const transliteratedLines = transliterated.split('\n');
    const translationLines = translated.split('\n');

    const maxLength = Math.max(...transliteratedLines.map(line => line.length));
    const maxLines = Math.max(transliteratedLines.length, translationLines.length);
    let content = '';

    for (let i = 0; i < maxLines; i++) {
        const tlitLine = transliteratedLines[i] || '';
        const tranLine = translationLines[i] || '';

        if (tlitLine.trim() === '' && tranLine.trim() === '') {
            content += '\n';
        } else {
            const paddedTlitLine = tlitLine.padEnd(maxLength, ' ');
            content += `${paddedTlitLine} | ${tranLine}\n`;
        }
    }
    return content.trim();
  };

  const handleDownloadSideBySideLyrics = useCallback(() => {
    if (!transliteratedLyrics || !translation || !selectedSong) return;
    const header = generateFileHeader(selectedSong);
    const sideBySideContent = generateSideBySideContent(transliteratedLyrics, translation);
    const fullContent = header + sideBySideContent;
    handleDownloadLyrics(fullContent, `${selectedSong.title.replace(/\s+/g, '_')}_englishlyrics_side-by-side.txt`);
  }, [transliteratedLyrics, translation, selectedSong, handleDownloadLyrics]);

  const handleScrollSync = useCallback((scrolledPanel: 'left' | 'right') => {
      if (isSyncingScroll.current) return;
      isSyncingScroll.current = true;

      const leftPanel = leftTranslationPanelRef.current;
      const rightPanel = rightTranslationPanelRef.current;

      if (leftPanel && rightPanel) {
          if (scrolledPanel === 'left') {
              rightPanel.scrollTop = leftPanel.scrollTop;
          } else {
              leftPanel.scrollTop = rightPanel.scrollTop;
          }
      }
      
      requestAnimationFrame(() => {
        isSyncingScroll.current = false;
      });
  }, []);


  const resetSearch = useCallback(() => {
    setSearchInput('');
    setError('');
    setFilmMatches([]);
    setSongMatches([]);
    setSelectedSong(null);
    setOriginalLyrics('');
    setInterleavedLyrics('');
    setTransliteratedLyrics('');
    setTranslation('');
    setTranslatedInterleavedLyrics('');
    setAppStep('SEARCH_INPUT');
    transliterationGenerated.current = false;
  }, []);

  const renderHeader = () => (
    <div className="text-center p-4 border-b border-gray-700">
      <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-500">LyricLearn</h1>
      <p className="text-gray-400 text-sm">Learn and Understand Non-English Songs</p>
    </div>
  );
  
  const renderLoading = () => (
    <div className="absolute inset-0 bg-gray-950 bg-opacity-80 flex flex-col items-center justify-center z-50">
      <div className="w-16 h-16 border-4 border-t-purple-500 border-r-purple-500 border-b-transparent border-l-transparent rounded-full animate-spin"></div>
      {loadingMessage && <p className="mt-4 text-lg text-gray-300">{loadingMessage}</p>}
    </div>
  );

  const renderSearchInput = () => (
    <div className="flex flex-col items-center justify-center h-full p-4">
      <div className="w-full max-w-lg text-center">
        <div className="flex justify-center mb-4 bg-gray-800 rounded-lg p-1">
            <button 
                onClick={() => setSearchType('LYRICS')}
                className={`w-1/2 py-2 rounded-md transition-colors text-sm font-semibold ${searchType === 'LYRICS' ? 'bg-purple-600 text-white' : 'text-gray-400 hover:bg-gray-700'}`}
            >
                Search by Lyrics
            </button>
            <button 
                onClick={() => setSearchType('FILM')}
                className={`w-1/2 py-2 rounded-md transition-colors text-sm font-semibold ${searchType === 'FILM' ? 'bg-purple-600 text-white' : 'text-gray-400 hover:bg-gray-700'}`}
            >
                Search by Film
            </button>
        </div>
        <div className="mb-4">
          <p className="text-xl text-gray-300">
            {searchType === 'LYRICS' ? 'Start by entering the first few words of a song.' : 'Enter a film name to find matching movies.'}
          </p>
        </div>
        <div className="relative">
          {searchType === 'LYRICS' 
            ? <MusicNoteIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" /> 
            : <FilmIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
          }
          <input
            ref={searchInputRef}
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
            placeholder={searchType === 'LYRICS' ? "e.g., Nilaave Vaa..." : "e.g., Mouna..."}
            className="w-full pl-10 pr-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
            aria-label={`Search for a song by ${searchType.toLowerCase()}`}
          />
        </div>
        {isLyricsSearchInvalid && (
            <p className="text-sm text-yellow-400 mt-2 text-left">Please enter atleast the first two words of the song to get reliable search results</p>
        )}
        <div className="mt-4 flex flex-col sm:flex-row gap-2 justify-center">
            <button
              onClick={handleSearch}
              disabled={isSearchDisabled}
              className={`w-full px-6 py-3 font-semibold rounded-lg transition-colors ${isSearchDisabled ? 'bg-gray-600 text-gray-400 cursor-not-allowed' : 'bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white'}`}
              aria-label="Search button"
            >
              Search {searchType === 'LYRICS' ? 'Lyrics' : 'Film'}
            </button>
        </div>
        {error && <div className="mt-4 p-3 bg-red-900 border border-red-700 text-red-200 rounded-lg flex items-center gap-2"><ErrorIcon className="w-5 h-5" />{error}</div>}
      </div>
    </div>
  );

  const renderChooseFilm = () => (
    <div className="flex flex-col h-full">
        <div className="p-4 flex items-center border-b border-gray-700">
            <button onClick={resetSearch} className="p-2 rounded-full hover:bg-gray-700 mr-4" aria-label="Back to search">
                <ArrowLeftIcon className="w-6 h-6 text-gray-300" />
            </button>
            <h2 className="text-xl font-semibold text-white">{filmMatches.length} Film{filmMatches.length > 1 ? 's' : ''} Found</h2>
        </div>
        <div className="flex-grow overflow-y-auto p-4 sm:px-8">
            <div className="space-y-3">
                {filmMatches.map((film, index) => (
                    <button key={index} onClick={() => handleSelectFilm(film)} className="w-full text-left p-4 bg-gray-800 hover:bg-gray-700 rounded-lg transition-colors duration-200 block">
                        <p className="text-lg font-bold text-purple-300">{film.film}</p>
                        <p className="text-sm text-gray-400">{film.year} - {film.language}</p>
                    </button>
                ))}
            </div>
        </div>
    </div>
  );

  const renderChooseSong = () => (
    <div className="flex flex-col h-full">
        <div className="p-4 flex items-center border-b border-gray-700">
            <button onClick={() => filmMatches.length > 0 ? setAppStep('CHOOSE_FILM') : resetSearch()} className="p-2 rounded-full hover:bg-gray-700 mr-4" aria-label="Back">
                <ArrowLeftIcon className="w-6 h-6 text-gray-300" />
            </button>
            <h2 className="text-xl font-semibold text-white">
                {songMatches.length > 0 ? `${songMatches.length} Song${songMatches.length > 1 ? 's' : ''} Found` : 'No Songs Found'}
            </h2>
        </div>
        <div className="flex-grow overflow-y-auto p-4 sm:px-8">
            {songMatches.length > 0 ? (
                <div className="space-y-3">
                    {songMatches.map((song, index) => (
                        <button key={index} onClick={() => handleSelectSong(song)} className="w-full text-left p-4 bg-gray-800 hover:bg-gray-700 rounded-lg transition-colors duration-200 block">
                            <p className="text-lg font-bold text-purple-300">{song.title}</p>
                            <p className="text-md text-gray-300">{song.artist}</p>
                            {song.film && <p className="text-sm text-gray-400 italic">{song.film} ({song.year}) - {song.language}</p>}
                        </button>
                    ))}
                </div>
            ) : (
                 <div className="flex items-center justify-center h-full">
                    <div className="text-center text-gray-400">
                        <MusicNoteIcon className="w-16 h-16 mx-auto mb-4 text-gray-600"/>
                        <p>No songs were found for the selected film.</p>
                        {error && <p className="mt-2 text-red-400">{error}</p>}
                    </div>
                </div>
            )}
        </div>
    </div>
  );

  const renderLyricsView = () => {
    if (!selectedSong) return null;

    const originalVisible = originalLyrics && !error;
    const interleavedVisible = interleavedLyrics && !error;
    const transliteratedVisible = transliteratedLyrics && !error;
    const translatedInterleavedVisible = translatedInterleavedLyrics && !error;
    const sideBySideVisible = transliteratedLyrics && translation && !error;
    
    const visiblePanels = [originalVisible, interleavedVisible, transliteratedVisible, translatedInterleavedVisible, sideBySideVisible].filter(Boolean);
    let gridLayoutClass = '';
    if (visiblePanels.length > 1) {
        gridLayoutClass = 'md:grid-cols-2';
    }
    if (visiblePanels.length > 2) {
        gridLayoutClass += ' lg:grid-cols-3';
    }

    return (
        <div className="flex flex-col h-full">
            <div className="p-4 flex items-center border-b border-gray-700">
                <button onClick={() => appStep === 'SHOW_LYRICS' && songMatches.length > 0 ? setAppStep('CHOOSE_SONG') : resetSearch()} className="p-2 rounded-full hover:bg-gray-700 mr-4" aria-label="Back to song selection">
                    <ArrowLeftIcon className="w-6 h-6 text-gray-300" />
                </button>
                <div>
                    <h2 className="text-xl font-bold text-purple-300">{selectedSong.title}</h2>
                    <p className="text-md text-gray-300">{selectedSong.artist}</p>
                </div>
            </div>
            <div className={`flex-grow overflow-y-auto p-4 grid grid-cols-1 ${gridLayoutClass} gap-4`}>
                {originalVisible && (
                    <div className="bg-gray-800 rounded-lg p-4 flex flex-col min-h-0 relative">
                         <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
                            <button 
                                onClick={() => {
                                  const header = generateFileHeader(selectedSong);
                                  handleCopyLyrics(header + originalLyrics, setIsCopied);
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Copy original lyrics"
                                title="Copy Lyrics"
                            >
                                {isCopied ? <CheckIcon className="w-5 h-5 text-green-400" /> : <CopyIcon className="w-5 h-5 text-gray-300" />}
                            </button>
                             <button 
                                onClick={() => {
                                  const header = generateFileHeader(selectedSong);
                                  handleDownloadLyrics(header + originalLyrics, `${selectedSong.title.replace(/\s+/g, '_')}_originallyrics.txt`);
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Download original lyrics"
                                title="Download Lyrics"
                            >
                                <DownloadIcon className="w-5 h-5 text-gray-300" />
                            </button>
                        </div>
                        <h3 className="text-lg font-semibold text-gray-300 mb-2 pr-24">Original Lyrics ({selectedSong.language})</h3>
                        <pre className="text-gray-200 whitespace-pre-wrap overflow-y-auto flex-grow font-sans scrollbar-hide">{originalLyrics}</pre>
                    </div>
                )}
                 {interleavedVisible && (
                    <div className="bg-gray-800 rounded-lg p-4 flex flex-col min-h-0 relative">
                        <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
                           <button 
                                onClick={() => {
                                    const header = generateFileHeader(selectedSong);
                                    handleCopyLyrics(header + interleavedLyrics, setIsInterleavedCopied)
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Copy interleaved lyrics"
                                title="Copy Interleaved"
                            >
                                {isInterleavedCopied ? <CheckIcon className="w-5 h-5 text-green-400" /> : <CopyIcon className="w-5 h-5 text-gray-300" />}
                            </button>
                             <button 
                                onClick={() => {
                                  const header = generateFileHeader(selectedSong);
                                  handleDownloadLyrics(header + interleavedLyrics, `${selectedSong.title.replace(/\s+/g, '_')}_interleaved.txt`);
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Download interleaved lyrics"
                                title="Download Interleaved"
                            >
                                <DownloadIcon className="w-5 h-5 text-gray-300" />
                            </button>
                        </div>
                        <h3 className="text-lg font-semibold text-gray-300 mb-2 flex items-center gap-2 pr-24">
                            <LayoutListIcon className="w-5 h-5 text-teal-300" />
                            Interleaved View (Learn)
                        </h3>
                        <pre className="text-gray-200 whitespace-pre-wrap overflow-y-auto flex-grow font-sans scrollbar-hide">{interleavedLyrics}</pre>
                    </div>
                )}
                {transliteratedVisible && (
                    <div className="bg-gray-800 rounded-lg p-4 flex flex-col min-h-0 relative">
                        <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
                           <button 
                                onClick={() => {
                                    const header = generateFileHeader(selectedSong);
                                    handleCopyLyrics(header + transliteratedLyrics, setIsTransliteratedCopied)
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Copy transliterated lyrics"
                                title="Copy Transliteration"
                            >
                                {isTransliteratedCopied ? <CheckIcon className="w-5 h-5 text-green-400" /> : <CopyIcon className="w-5 h-5 text-gray-300" />}
                            </button>
                             <button 
                                onClick={() => {
                                  const header = generateFileHeader(selectedSong);
                                  handleDownloadLyrics(header + transliteratedLyrics, `${selectedSong.title.replace(/\s+/g, '_')}_transliteration.txt`);
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Download transliterated lyrics"
                                title="Download Transliteration"
                            >
                                <DownloadIcon className="w-5 h-5 text-gray-300" />
                            </button>
                        </div>
                        <div className="flex justify-between items-center w-full mb-2">
                            <h3 className="text-lg font-semibold text-gray-300 flex items-center gap-2">
                                <LanguagesIcon className="w-5 h-5 text-blue-300" />
                                Transliteration (Sing-Along)
                            </h3>
                            <button
                                onClick={() => setDetailedDiction(!detailedDiction)}
                                className={`flex items-center gap-2 px-3 py-1 text-xs rounded-full transition-colors ${
                                    detailedDiction ? 'bg-teal-500 text-white' : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                                }`}
                                title={detailedDiction ? "Switch to Simple Mode" : "Switch to Detailed Diction"}
                            >
                                <DialectIcon className="w-4 h-4" />
                                Detailed Diction
                            </button>
                        </div>

                        <pre className="text-gray-200 whitespace-pre-wrap overflow-y-auto flex-grow font-sans scrollbar-hide">{transliteratedLyrics}</pre>
                    </div>
                )}
                {translatedInterleavedVisible && (
                    <div className="bg-gray-800 rounded-lg p-4 flex flex-col min-h-0 relative">
                        <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
                            <button 
                                onClick={() => {
                                    const header = generateFileHeader(selectedSong);
                                    handleCopyLyrics(header + translatedInterleavedLyrics, setIsTranslatedInterleavedCopied)
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Copy translation"
                                title="Copy Translation (Line-by-Line)"
                            >
                                {isTranslatedInterleavedCopied ? <CheckIcon className="w-5 h-5 text-green-400" /> : <CopyIcon className="w-5 h-5 text-gray-300" />}
                            </button>
                             <button 
                                onClick={handleDownloadEnglishLyrics}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Download English lyrics (Transliteration + Translation)"
                                title="Download English Lyrics (Combined)"
                            >
                                <DownloadIcon className="w-5 h-5 text-gray-300" />
                            </button>
                        </div>
                        <h3 className="text-lg font-semibold text-gray-300 mb-2 flex items-center gap-2 pr-24">
                            <SparklesIcon className="w-5 h-5 text-yellow-300" />
                            Translation (Line-by-Line)
                        </h3>
                        <pre className="text-gray-200 whitespace-pre-wrap overflow-y-auto flex-grow font-sans scrollbar-hide">{translatedInterleavedLyrics}</pre>
                    </div>
                )}
                {sideBySideVisible && (
                    <div className="bg-gray-800 rounded-lg p-4 flex flex-col min-h-0 relative">
                        <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
                            <button 
                                onClick={() => {
                                    const header = generateFileHeader(selectedSong);
                                    const sideBySideContent = generateSideBySideContent(transliteratedLyrics, translation);
                                    handleCopyLyrics(header + sideBySideContent, setIsSideBySideCopied);
                                }}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Copy translation (Side-by-Side)"
                                title="Copy Translation (Side-by-Side)"
                            >
                                {isSideBySideCopied ? <CheckIcon className="w-5 h-5 text-green-400" /> : <CopyIcon className="w-5 h-5 text-gray-300" />}
                            </button>
                             <button 
                                onClick={handleDownloadSideBySideLyrics}
                                className="p-2 bg-gray-700 rounded-full hover:bg-gray-600 transition-all duration-200"
                                aria-label="Download English lyrics (Side-by-Side)"
                                title="Download English Lyrics (Side-by-Side)"
                            >
                                <DownloadIcon className="w-5 h-5 text-gray-300" />
                            </button>
                        </div>
                        <h3 className="text-lg font-semibold text-gray-300 mb-2 flex items-center gap-2 pr-24">
                           <ColumnsIcon className="w-5 h-5 text-indigo-300" />
                            Translation (Side-by-Side)
                        </h3>
                        <div className="grid grid-cols-2 gap-x-4 flex-grow overflow-hidden">
                            <div ref={leftTranslationPanelRef} onScroll={() => handleScrollSync('left')} className="overflow-y-auto scrollbar-hide">
                                <h4 className="text-sm font-semibold text-gray-400 mb-2 sticky top-0 bg-gray-800 pb-1 z-10">Transliteration</h4>
                                <pre className="text-gray-200 whitespace-pre-wrap font-sans text-sm">{transliteratedLyrics}</pre>
                            </div>
                            <div ref={rightTranslationPanelRef} onScroll={() => handleScrollSync('right')} className="overflow-y-auto scrollbar-hide">
                                 <h4 className="text-sm font-semibold text-gray-400 mb-2 sticky top-0 bg-gray-800 pb-1 z-10">Translation</h4>
                                <pre className="text-gray-200 whitespace-pre-wrap font-sans text-sm">{translation}</pre>
                            </div>
                        </div>
                    </div>
                )}

            </div>
            <div className="p-4 border-t border-gray-700 flex flex-col sm:flex-row gap-2 justify-center">
                {!transliteratedLyrics && originalLyrics && !error && (
                     <button onClick={handleGetTransliteration} className="w-full sm:w-auto px-6 py-3 font-semibold rounded-lg bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 text-white transition-colors">
                        Transliterate to English
                    </button>
                )}
                {transliteratedLyrics && !translation && !error && (
                     <button onClick={handleGetTranslation} className="w-full sm:w-auto px-6 py-3 font-semibold rounded-lg bg-gradient-to-r from-green-500 to-teal-500 hover:from-green-600 hover:to-teal-600 text-white transition-colors">
                        Translate to English
                    </button>
                )}
                <button onClick={resetSearch} className="w-full sm:w-auto px-6 py-3 font-semibold rounded-lg bg-gray-700 hover:bg-gray-600 text-white transition-colors">
                    Start a New Search
                </button>
            </div>
             {error && <div className="m-4 p-3 bg-red-900 border border-red-700 text-red-200 rounded-lg flex items-center gap-2"><ErrorIcon className="w-5 h-5" />{error}</div>}
        </div>
    );
  };

  const renderContent = () => {
    switch(appStep) {
      case 'SEARCH_INPUT':
        return renderSearchInput();
      case 'CHOOSE_FILM':
        return renderChooseFilm();
      case 'CHOOSE_SONG':
        return renderChooseSong();
      case 'SHOW_LYRICS':
        return renderLyricsView();
      default:
        return renderSearchInput();
    }
  }

  return (
    <div className="h-screen w-screen bg-gray-900 text-white font-sans flex flex-col">
      {isLoading && renderLoading()}
      {renderHeader()}
      <main className="flex-grow relative min-h-0">
        {renderContent()}
      </main>
    </div>
  );
};

export default App;
