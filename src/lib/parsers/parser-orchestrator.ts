/**
 * Parser orchestrator that selects and routes to appropriate parsing strategy.
 * Implements automatic journal detection and parser selection.
 */

import type { ParserInput, ParserOutput, ParserStrategy } from "./parser-types";
import { aaParser } from "./aa-parser";
import { detectJournal } from "./journal-detection";

export class ParserOrchestrator {
  private strategies: ParserStrategy[] = [];
  private cache = new Map<string, ParserOutput>();

  constructor() {
    // Register strategies in priority order
    this.registerStrategy(aaParser);
    // Future: add more journal-specific parsers here
    // this.registerStrategy(apjParser);
    // this.registerStrategy(ajParser);
    // Generic PDF parser would be lowest priority
  }

  /**
   * Register a parser strategy
   */
  registerStrategy(strategy: ParserStrategy): void {
    this.strategies.push(strategy);
    // Sort by priority (higher first)
    this.strategies.sort((a, b) => b.priority - a.priority);
  }

  /**
   * Parse document with automatic strategy selection
   */
  async parse(input: ParserInput): Promise<ParserOutput> {
    // Check cache (use document URL or PDF hash as key)
    const cacheKey = this.getCacheKey(input);
    if (cacheKey && this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey)!;
    }

    // Try strategies in priority order
    let result: ParserOutput | null = null;

    for (const strategy of this.strategies) {
      try {
        const canHandle = await strategy.canHandle(input);
        if (canHandle) {
          result = await strategy.parse(input);
          if (result.success) {
            break;
          }
        }
      } catch (error) {
        // Strategy failed, continue to next
        continue;
      }
    }

    // If no strategy succeeded, return error
    if (!result) {
      result = {
        success: false,
        error: "No parser could handle this document",
        parserUsed: "unknown",
        parseTime: 0,
      };
    }

    // Detect journal for diagnostics
    if (!result.success) {
      const detection = await detectJournal(input);
      if (detection.journal) {
        result.error += ` (detected: ${detection.journal})`;
      }
    }

    // Cache result
    if (cacheKey && result.success) {
      this.cache.set(cacheKey, result);
    }

    return result;
  }

  /**
   * Get cache key for input
   */
  private getCacheKey(input: ParserInput): string | null {
    if (input.pdfUrl) {
      return `pdf:${input.pdfUrl}`;
    }
    if (input.documentMetadata?.arxivId) {
      return `arxiv:${input.documentMetadata.arxivId}`;
    }
    // Could add PDF hash here for content-based caching
    return null;
  }

  /**
   * Clear cache (useful for testing or when parser improvements are deployed)
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Get available strategies for diagnostics
   */
  getStrategies(): Array<{ name: string; priority: number }> {
    return this.strategies.map(s => ({ name: s.name, priority: s.priority }));
  }
}

export const parserOrchestrator = new ParserOrchestrator();
