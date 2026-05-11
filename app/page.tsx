'use client';

import { useState } from 'react';

export default function Home() {
  const [videoUrl, setVideoUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [originalData, setOriginalData] = useState<any>(null);
  const [parsedContent, setParsedContent] = useState<any>(null);
  const [translatedSections, setTranslatedSections] = useState<any>(null);
  const [translatedTimeline, setTranslatedTimeline] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState('outline');
  const [summaryType, setSummaryType] = useState('90sec');
  const [flippedCards, setFlippedCards] = useState<Set<number>>(new Set());
  const [selectedLanguage, setSelectedLanguage] = useState('en');
  const [translating, setTranslating] = useState(false);

  const parseContent = (text: string) => {
    const sections = { outline: '', summaries: '', flashcards: [] as any[] };
    
    const parts = text.split(/(?=\d+\.\s+)/);
    
    for (let part of parts) {
      if (part.match(/^1\.\s*Structured Outline/i)) {
        const match = part.match(/Structured Outline[:\s]*([\s\S]*?)(?=\d+\.\s+Summaries|$)/i);
        if (match) sections.outline = match[1].trim();
      } else if (part.match(/^2\.\s*Summaries/i)) {
        const match = part.match(/Summaries[:\s]*([\s\S]*?)(?=\d+\.\s+Flashcards|$)/i);
        if (match) sections.summaries = match[1].trim();
      } else if (part.match(/^3\.\s*Flashcards/i)) {
        const match = part.match(/Flashcards[:\s]*([\s\S]*)/i);
        if (match) {
          const cardMatches = match[1].matchAll(/[-•]?\s*Q:\s*(.+?)\s+A:\s*(.+?)(?=\s*[-•]?\s*Q:|$)/gs);
          for (let m of cardMatches) {
            sections.flashcards.push({ 
              question: m[1].trim(), 
              answer: m[2].trim() 
            });
          }
        }
      }
    }
    
    console.log('=== PARSED SECTIONS ===');
    console.log('Outline length:', sections.outline.length);
    console.log('Summaries length:', sections.summaries.length);
    console.log('Flashcards count:', sections.flashcards.length);
    
    return sections;
  };

  const analyzeVideo = async () => {
    if (!videoUrl) {
      setError('Please enter a YouTube URL');
      return;
    }

    setLoading(true);
    setError('');
    setOriginalData(null);
    setParsedContent(null);
    setTranslatedSections(null);
    setSelectedLanguage('en');

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoUrl }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Analysis failed');
      }

      console.log('=== RAW API RESPONSE ===');
      console.log(result);

      setOriginalData(result);
      
      const parsed = parseContent(result.analysis);
      setParsedContent(parsed);
      setActiveTab('outline');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // SIMPLIFIED: Use existing translate API that already exists
  const translateContent = async (language: string) => {
    if (language === 'en' || !parsedContent) {
      setTranslatedSections(null);
      setTranslatedTimeline([]);
      return;
    }

    setTranslating(true);
    
    try {
      console.log('Starting translation to:', language);
      
      // Combine all content into one string for translation
      const combinedContent = {
        outline: parsedContent.outline,
        summaries: parsedContent.summaries,
        flashcards: parsedContent.flashcards
      };
      
      const response = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: JSON.stringify(combinedContent),
          targetLanguage: language,
        }),
      });

      const result = await response.json();
      console.log('Translation response:', result);

      if (response.ok && result.translatedText) {
        try {
          const translated = JSON.parse(result.translatedText);
          setTranslatedSections(translated);
          console.log('Translation successful!');
        } catch (parseError) {
          console.error('Failed to parse translation:', parseError);
          setTranslatedSections(parsedContent);
        }
      } else {
        console.error('Translation failed:', result);
        setTranslatedSections(parsedContent);
      }
      
      // Also translate timeline if it exists
      if (originalData?.topicTimeline && originalData.topicTimeline.length > 0) {
        const timelineContent = originalData.topicTimeline.map((t: any) => ({
          topic: t.topic,
          summary: t.summary
        }));
        
        const timelineResponse = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: JSON.stringify(timelineContent),
            targetLanguage: language,
          }),
        });
        
        const timelineResult = await timelineResponse.json();
        if (timelineResult.translatedText) {
          try {
            const translatedTimelineData = JSON.parse(timelineResult.translatedText);
            const mergedTimeline = originalData.topicTimeline.map((item: any, idx: number) => ({
              ...item,
              topic: translatedTimelineData[idx]?.topic || item.topic,
              summary: translatedTimelineData[idx]?.summary || item.summary
            }));
            setTranslatedTimeline(mergedTimeline);
          } catch (e) {
            console.error('Timeline translation parse error:', e);
          }
        }
      }
      
    } catch (err) {
      console.error('Translation error:', err);
      setTranslatedSections(parsedContent);
    } finally {
      setTranslating(false);
    }
  };

  const handleLanguageChange = (language: string) => {
    setSelectedLanguage(language);
    translateContent(language);
  };

  const handleSearch = async () => {
    if (!searchQuery || !originalData?.embeddings) return;

    try {
      // If in Spanish/Chinese, translate the query first
      let searchQueryToUse = searchQuery;
      
      if (selectedLanguage !== 'en') {
        const translateResponse = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: searchQuery,
            targetLanguage: 'en', // Translate query back to English
          }),
        });
        
        const translateResult = await translateResponse.json();
        if (translateResult.translatedText) {
          // Remove JSON wrapper if present
          try {
            const parsed = JSON.parse(translateResult.translatedText);
            searchQueryToUse = parsed;
          } catch {
            searchQueryToUse = translateResult.translatedText;
          }
        }
      }

      const response = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: searchQueryToUse,
          embeddings: originalData.embeddings,
        }),
      });

      const result = await response.json();
      
      // If in Spanish/Chinese, translate the results
      if (selectedLanguage !== 'en' && result.results && result.results.length > 0) {
        const textsToTranslate = result.results.map((r: any) => r.text);
        
        const translateResponse = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: JSON.stringify(textsToTranslate),
            targetLanguage: selectedLanguage,
          }),
        });
        
        const translateResult = await translateResponse.json();
        if (translateResult.translatedText) {
          try {
            const translatedTexts = JSON.parse(translateResult.translatedText);
            result.results = result.results.map((r: any, idx: number) => ({
              ...r,
              text: translatedTexts[idx] || r.text
            }));
          } catch (e) {
            console.error('Failed to parse translated search results');
          }
        }
      }
      
      setSearchResults(result.results || []);
    } catch (err) {
      console.error('Search failed:', err);
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const toggleCard = (index: number) => {
    const newFlipped = new Set(flippedCards);
    if (newFlipped.has(index)) {
      newFlipped.delete(index);
    } else {
      newFlipped.add(index);
    }
    setFlippedCards(newFlipped);
  };

  const currentContent = selectedLanguage === 'en' ? parsedContent : (translatedSections || parsedContent);
  const topicTimeline = selectedLanguage === 'en' 
    ? (originalData?.topicTimeline || [])
    : (translatedTimeline.length > 0 ? translatedTimeline : (originalData?.topicTimeline || []));

  // FIXED: Extract summary by type - stops at next version header
  const getSummary = (type: string) => {
    if (!currentContent?.summaries) return 'No summary available';
    const text = currentContent.summaries;
    
    if (type === '90sec') {
      // Match everything after "90 segundos:" or "90-second version:"
      // STOP at next version header
      const patterns = [
        /(?:90 segundos|90-second version):\s*\n?([\s\S]*?)(?=\n\n(?:Versión de 5 minutos|5-minute version|Versión completa|Versión detallada|Comprehensive version|Full version):|$)/i,
        /^([\s\S]*?)(?=\n\n(?:Versión de 5 minutos|5-minute version|Versión completa|Versión detallada|Comprehensive version):|$)/i
      ];
      
      for (let pattern of patterns) {
        const match = text.match(pattern);
        if (match && match[1] && match[1].trim().length > 50) {
          return match[1].trim();
        }
      }
      
      const paragraphs = text.split('\n\n').filter((p: string) => p.trim().length > 50);
      return paragraphs[0] || text.substring(0, 400);
      
    } else if (type === '5min') {
      // Match everything after "Versión de 5 minutos:" or "5-minute version:"
      // STOP at comprehensive/full version headers
      const patterns = [
        /(?:Versión de 5 minutos|5-minute version):\s*\n?([\s\S]*?)(?=\n\n(?:Versión completa|Versión detallada|Comprehensive version|Full version):|$)/i,
      ];
      
      for (let pattern of patterns) {
        const match = text.match(pattern);
        if (match && match[1] && match[1].trim().length > 100) {
          return match[1].trim();
        }
      }
      
      const paragraphs = text.split('\n\n').filter((p: string) => p.trim().length > 50);
      return paragraphs.slice(1, 3).join('\n\n') || text.substring(400, 1500);
      
    } else {
      // Full version - everything after comprehensive/full headers
      const patterns = [
        /(?:Versión completa|Versión detallada|Comprehensive version|Full version):\s*\n?([\s\S]+)/i,
      ];
      
      for (let pattern of patterns) {
        const match = text.match(pattern);
        if (match && match[1] && match[1].trim().length > 200) {
          return match[1].trim();
        }
      }
      
      return text;
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-8">
      <div className="max-w-6xl mx-auto">
        <header className="text-center mb-12">
          <h1 className="text-5xl font-bold text-indigo-900 mb-4">
            Lecture Study Companion
          </h1>
          <p className="text-xl text-gray-700">
            Transform any YouTube lecture into a complete study environment
          </p>
        </header>

        <div className="bg-white rounded-xl shadow-lg p-8 mb-8">
          <div className="flex gap-4">
            <input
              type="text"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="Paste YouTube lecture URL here..."
              className="flex-1 px-6 py-4 border-2 border-gray-300 rounded-lg focus:border-indigo-500 focus:outline-none text-lg text-gray-900 placeholder:text-gray-500"
            />
            <button
              onClick={analyzeVideo}
              disabled={loading}
              className="px-8 py-4 bg-indigo-600 text-white rounded-lg font-semibold hover:bg-indigo-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? 'Analyzing...' : 'Analyze'}
            </button>
          </div>
          {error && (
            <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
              {error}
            </div>
          )}
        </div>

        {loading && (
          <div className="bg-white rounded-xl shadow-lg p-12 text-center">
            <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-indigo-600 mx-auto mb-4"></div>
            <h3 className="text-2xl font-semibold text-gray-800 mb-2">
              Processing Your Lecture
            </h3>
            <p className="text-gray-600">
              Extracting transcript, analyzing content, creating study materials...
            </p>
          </div>
        )}

        {originalData && !loading && parsedContent && (
          <div className="bg-white rounded-xl shadow-lg overflow-hidden">
            <div className="bg-gray-50 p-4 border-b border-gray-200">
              <div className="flex items-center gap-4">
                <label className="font-semibold text-gray-700">Study Language:</label>
                <select
                  value={selectedLanguage}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  disabled={translating}
                  className="px-4 py-2 border-2 border-gray-300 rounded-lg focus:border-indigo-500 focus:outline-none text-gray-900 disabled:opacity-50"
                >
                  <option value="en">English (Original)</option>
                  <option value="es">Spanish (Español)</option>
                  <option value="zh">Chinese (中文)</option>
                </select>
                {translating && (
                  <div className="flex items-center gap-2">
                    <div className="animate-spin rounded-full h-4 w-4 border-2 border-indigo-600 border-t-transparent"></div>
                    <span className="text-sm text-indigo-600">Translating...</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex border-b border-gray-200 bg-gray-50 overflow-x-auto">
              {['outline', 'summary', 'flashcards', 'search', 'timeline'].map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`flex-1 px-6 py-4 font-semibold transition-colors whitespace-nowrap ${
                    activeTab === tab 
                      ? 'bg-white text-indigo-600 border-b-2 border-indigo-600' 
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {tab === 'outline' && '📋 Outline'}
                  {tab === 'summary' && '📝 Summary'}
                  {tab === 'flashcards' && '🎴 Flashcards'}
                  {tab === 'search' && '🔍 Search'}
                  {tab === 'timeline' && '⏱️ Timeline'}
                </button>
              ))}
            </div>

            <div className="p-8">
              {activeTab === 'outline' && (
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">
                    Structured Outline
                  </h2>
                  <div className="bg-gray-50 p-6 rounded-lg border border-gray-200">
                    <div className="whitespace-pre-line text-gray-900 text-lg leading-relaxed font-sans space-y-2">
                      {currentContent?.outline || 'No outline available'}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'summary' && (
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-2xl font-bold text-gray-900">Summary</h2>
                    <select
                      value={summaryType}
                      onChange={(e) => setSummaryType(e.target.value)}
                      className="px-4 py-2 border-2 border-gray-300 rounded-lg focus:border-indigo-500 focus:outline-none text-gray-900"
                    >
                      <option value="90sec">90 Second Version</option>
                      <option value="5min">5 Minute Version</option>
                      <option value="full">Full Version</option>
                    </select>
                  </div>
                  <div className="bg-gray-50 p-6 rounded-lg border border-gray-200">
                    <div className="prose prose-lg max-w-none">
                      <div className="whitespace-pre-line text-gray-900 text-base leading-relaxed">
                        {getSummary(summaryType)}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'flashcards' && (
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 mb-6">
                    Flashcards ({currentContent?.flashcards.length || 0})
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {currentContent?.flashcards && currentContent.flashcards.length > 0 ? (
                      currentContent.flashcards.map((card: any, idx: number) => (
                        <div
                          key={idx}
                          onClick={() => toggleCard(idx)}
                          className="relative h-64 cursor-pointer group"
                          style={{ perspective: '1000px' }}
                        >
                          <div
                            style={{
                              transformStyle: 'preserve-3d',
                              transform: flippedCards.has(idx) ? 'rotateY(180deg)' : 'rotateY(0deg)',
                              transition: 'transform 0.6s'
                            }}
                            className="relative w-full h-full"
                          >
                            <div
                              className="absolute w-full h-full bg-white border-2 border-indigo-300 rounded-xl p-6 flex flex-col items-center justify-center shadow-lg group-hover:shadow-xl transition-shadow"
                              style={{ backfaceVisibility: 'hidden' }}
                            >
                              <div className="text-center">
                                <p className="text-xs text-indigo-600 font-semibold mb-3 uppercase tracking-wide">
                                  Question {idx + 1}
                                </p>
                                <p className="text-gray-900 text-base font-medium leading-relaxed">
                                  {card.question}
                                </p>
                                <p className="text-xs text-gray-500 mt-4">Click to reveal answer</p>
                              </div>
                            </div>
                            <div
                              className="absolute w-full h-full bg-gradient-to-br from-indigo-50 to-blue-50 border-2 border-indigo-400 rounded-xl p-6 flex flex-col items-center justify-center shadow-lg"
                              style={{
                                backfaceVisibility: 'hidden',
                                transform: 'rotateY(180deg)'
                              }}
                            >
                              <div className="text-center">
                                <p className="text-xs text-indigo-700 font-semibold mb-3 uppercase tracking-wide">
                                  Answer
                                </p>
                                <p className="text-gray-900 text-base leading-relaxed">
                                  {card.answer}
                                </p>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-gray-600 col-span-2">No flashcards found. Try analyzing the video again.</p>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'search' && (
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 mb-6">Search Lecture</h2>
                  <div className="flex gap-4 mb-6">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Ask any question about the lecture..."
                      className="flex-1 px-6 py-3 border-2 border-gray-300 rounded-lg focus:border-indigo-500 focus:outline-none text-gray-900 placeholder:text-gray-500"
                      onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                    />
                    <button
                      onClick={handleSearch}
                      className="px-8 py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 transition-colors"
                    >
                      Search
                    </button>
                  </div>
                  {searchResults.length > 0 && (
                    <div className="space-y-4">
                      {searchResults.map((result, idx) => (
                        <div key={idx} className="p-4 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 transition-colors">
                          <div className="flex justify-between mb-2">
                            <span className="font-semibold text-green-800">
                              Found at {formatTime(result.timestamp)}
                            </span>
                            <span className="text-sm text-gray-600">
                              {(result.similarity * 100).toFixed(1)}% match
                            </span>
                          </div>
                          <p className="text-gray-800">{result.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'timeline' && (
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 mb-6">Lecture Timeline</h2>
                  <div className="space-y-6">
                    {topicTimeline && topicTimeline.length > 0 ? (
                      topicTimeline.map((segment: any, idx: number) => (
                        <div
                          key={idx}
                          className="border-l-4 border-indigo-500 pl-6 pb-4 hover:bg-gray-50 rounded-r-lg transition-colors cursor-pointer"
                        >
                          <div className="flex items-start gap-4">
                            <span className="font-mono text-indigo-600 font-bold text-lg min-w-[80px]">
                              {formatTime(segment.timestamp)}
                            </span>
                            <div className="flex-1">
                              <h3 className="text-xl font-semibold text-gray-900 mb-2">
                                {segment.topic}
                              </h3>
                              <p className="text-gray-700">
                                {segment.summary}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="space-y-2 max-h-96 overflow-y-auto">
                        {originalData.transcript.map((item: any, idx: number) => (
                          <div
                            key={idx}
                            className="flex gap-4 p-3 hover:bg-gray-50 rounded-lg transition-colors"
                          >
                            <span className="font-mono text-indigo-600 font-semibold min-w-[60px]">
                              {formatTime(item.timestamp)}
                            </span>
                            <p className="text-gray-800">{item.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}