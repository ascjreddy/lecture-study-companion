import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Agent 4: Semantic Search
export async function POST(request: NextRequest) {
  try {
    const { query, embeddings } = await request.json();

    if (!query || !embeddings) {
      return NextResponse.json(
        { error: 'Query and embeddings are required' },
        { status: 400 }
      );
    }

    // Create embedding for the search query
    const queryEmbedding = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: query,
    });

    const queryVector = queryEmbedding.data[0].embedding;

    // Calculate cosine similarity
    const results = embeddings.map((item: any) => {
      const similarity = cosineSimilarity(queryVector, item.embedding);
      return {
        text: item.text,
        timestamp: item.timestamp,
        similarity,
      };
    });

    // Sort by similarity and return top 3
    results.sort((a, b) => b.similarity - a.similarity);
    const topResults = results.slice(0, 3);

    return NextResponse.json({
      success: true,
      results: topResults,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Search failed' },
      { status: 500 }
    );
  }
}

// Helper function: Calculate cosine similarity
function cosineSimilarity(a: number[], b: number[]): number {
  const dotProduct = a.reduce((sum, val, i) => sum + val * b[i], 0);
  const magnitudeA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
  const magnitudeB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
  return dotProduct / (magnitudeA * magnitudeB);
}