export function summarize(values: readonly number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const percentile = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1];
  return {
    count: values.length,
    mean,
    median: sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2,
    standardDeviation: Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length),
    p95: percentile(0.95),
  };
}

export function audioIntegrity(samples: Float32Array) {
  let peak = 0;
  let sum = 0;
  let nonFinite = 0;
  let clipped = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample)) {
      nonFinite++;
      continue;
    }
    peak = Math.max(peak, Math.abs(sample));
    sum += sample * sample;
    if (Math.abs(sample) >= 1) clipped++;
  }
  return { peak, rms: samples.length ? Math.sqrt(sum / samples.length) : 0, nonFinite, clipped, samples: samples.length };
}
