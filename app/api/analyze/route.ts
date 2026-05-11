import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import { YoutubeTranscript } from 'youtube-transcript';

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Agent 1: Transcript Extractor - FIXED FOR VERCEL
async function extractTranscript(videoUrl: string) {
  try {
    const videoId = videoUrl.split('v=')[1]?.split('&')[0] || videoUrl.split('/').pop();
    if (!videoId) throw new Error('Invalid YouTube URL');
    
    // Try the youtube-transcript package first
    try {
      const transcript = await YoutubeTranscript.fetchTranscript(videoId);
      return transcript.map((item: any) => ({
        text: item.text,
        timestamp: item.offset / 1000,
        duration: item.duration / 1000,
      }));
    } catch (transcriptError) {
      // Fallback: Use YouTube's timedtext API directly
      const response = await fetch(
        `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&fmt=json3`
      );
      
      if (!response.ok) {
        throw new Error('Could not fetch transcript. Video may not have captions.');
      }
      
      const data = await response.json();
      if (!data.events) {
        throw new Error('No transcript data available for this video.');
      }
      
      return data.events
        .filter((event: any) => event.segs)
        .map((event: any) => ({
          text: event.segs.map((seg: any) => seg.utf8).join(''),
          timestamp: event.tStartMs / 1000,
          duration: event.dDurationMs ? event.dDurationMs / 1000 : 2,
        }))
        .filter((item: any) => item.text.trim());
    }
  } catch (error) {
    throw new Error('Could not fetch transcript. Video may not have captions.');
  }
}

// Agent 2: Content Analyzer - IMPROVED VERSION
async function analyzeContent(transcript: any[]) {
  const fullText = transcript.map(t => t.text).join(' ');
  
  const completion = await openai.chat.completions.create({
    model: 'gpt-4',
    messages: [
      {
        role: 'system',
        content: 'You are an expert educational content analyzer. Create clear, well-structured study materials with proper formatting and hierarchy.',
      },
      {
        role: 'user',
        content: `Analyze this lecture and create study materials in this EXACT format:

1. Structured Outline

I. [Main Topic 1 - clear, descriptive title]
   A. [Subtopic with specific content]
      1. [Concrete key point]
      2. [Concrete key point]
   B. [Another subtopic]
      1. [Key point]
      2. [Key point]

II. [Main Topic 2]
   A. [Subtopic]
      1. [Key point]
      2. [Key point]
   B. [Subtopic]
      1. [Key point]

(Continue with 3-5 main topics. Use Roman numerals for main topics, capital letters for subtopics, and numbers for key points)

2. Summaries

90-second version:
[Write exactly 2-3 clear sentences that capture the core message a student needs to remember]

5-minute version:
[Write 2-3 well-structured paragraphs covering the main topics and their key takeaways. Each paragraph should focus on one major theme]

Comprehensive version:
[Write 4-6 detailed paragraphs that thoroughly explain all major concepts, examples, and conclusions. Organize by topic with smooth transitions between paragraphs]

3. Flashcards
- Q: What is [key concept]?
  A: [Clear, complete answer in 1-2 sentences]
- Q: Why is [concept] important?
  A: [Explanation with context]
- Q: How does [process] work?
  A: [Step-by-step or clear explanation]
- Q: What's the difference between [A] and [B]?
  A: [Comparison with key distinctions]
- Q: When would you use [technique/concept]?
  A: [Practical application]
- Q: What are the main components of [system]?
  A: [List and brief explanation]
- Q: What problem does [concept] solve?
  A: [Problem and solution]
- Q: How do [A] and [B] relate?
  A: [Relationship explanation]
- Q: What is an example of [concept]?
  A: [Concrete example from lecture]
- Q: What are the key takeaways about [main topic]?
  A: [Summary of main points]

Create exactly 10 flashcards. Make questions specific and answers complete. Format: "- Q:" followed by "  A:" on next line.

Transcript: ${fullText.slice(0, 15000)}`,
      },
    ],
    temperature: 0.3,
  });

  return completion.choices[0].message.content;
}

// Agent 2B: Topic-Based Timeline Grouping
async function createTopicTimeline(transcript: any[], analysis: string) {
  const fullText = transcript.map(t => t.text).join(' ');
  
  // Extract outline topics from analysis
  const outlineMatch = analysis.match(/1\. Structured Outline([\s\S]*?)2\. Summaries/);
  const outline = outlineMatch ? outlineMatch[1] : '';
  
  const completion = await openai.chat.completions.create({
    model: 'gpt-4',
    messages: [
      {
        role: 'system',
        content: 'You are analyzing a lecture transcript to identify logical topic breaks.',
      },
      {
        role: 'user',
        content: `Given this outline:
${outline}

And this transcript with timestamps, identify 8-12 logical topic breaks where the lecture shifts from one major point to another.

For each topic segment, provide:
- Topic title (brief, descriptive)
- Start timestamp (in seconds)
- Key point covered

Return as JSON array:
[
  {"topic": "Introduction to X", "timestamp": 0, "summary": "Brief 1-sentence summary"},
  {"topic": "Main Concept Y", "timestamp": 125, "summary": "Brief 1-sentence summary"}
]

Transcript with timestamps:
${transcript.slice(0, 100).map(t => `[${Math.floor(t.timestamp)}s] ${t.text}`).join('\n')}`,
      },
    ],
    temperature: 0.3,
  });

  try {
    const content = completion.choices[0].message.content || '[]';
    const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    return JSON.parse(cleaned);
  } catch (e) {
    // Fallback to time-based segments if parsing fails
    const segments = [];
    const duration = transcript[transcript.length - 1]?.timestamp || 600;
    const numSegments = Math.min(10, Math.floor(duration / 60));
    
    for (let i = 0; i < numSegments; i++) {
      segments.push({
        topic: `Section ${i + 1}`,
        timestamp: (duration / numSegments) * i,
        summary: 'Content segment'
      });
    }
    return segments;
  }
}

// Agent 3: Create embeddings for search
async function createEmbeddings(transcript: any[]) {
  const chunks = [];
  let currentChunk = '';
  let currentTimestamp = 0;

  for (const item of transcript) {
    if (currentChunk.length + item.text.length > 500) {
      chunks.push({ text: currentChunk, timestamp: currentTimestamp });
      currentChunk = item.text;
      currentTimestamp = item.timestamp;
    } else {
      if (currentChunk === '') currentTimestamp = item.timestamp;
      currentChunk += ' ' + item.text;
    }
  }
  if (currentChunk) chunks.push({ text: currentChunk, timestamp: currentTimestamp });

  const embeddings = await Promise.all(
    chunks.map(async (chunk) => {
      const response = await openai.embeddings.create({
        model: 'text-embedding-3-small',
        input: chunk.text,
      });
      return {
        text: chunk.text,
        timestamp: chunk.timestamp,
        embedding: response.data[0].embedding,
      };
    })
  );

  return embeddings;
}

// Orchestrator
export async function POST(request: NextRequest) {
  try {
    const { videoUrl } = await request.json();

    if (!videoUrl) {
      return NextResponse.json({ error: 'Video URL is required' }, { status: 400 });
    }

    // Agent 1: Extract transcript
    const transcript = await extractTranscript(videoUrl);
    
    // Agent 2: Analyze content
    const analysis = await analyzeContent(transcript);
    
    // Agent 2B: Create topic-based timeline
    const topicTimeline = await createTopicTimeline(transcript, analysis);
    
    // Agent 3: Create search embeddings
    const embeddings = await createEmbeddings(transcript);

    return NextResponse.json({
      success: true,
      transcript,
      analysis,
      topicTimeline,
      embeddings,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Analysis failed' },
      { status: 500 }
    );
  }
}
