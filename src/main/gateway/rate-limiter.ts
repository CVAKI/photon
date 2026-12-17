/** Token bucket, in memory: `capacity` requests at once, refilled at `refillPerSec`. */
export class TokenBucket {
  private tokens: number
  private last: number

  constructor(
    private capacity: number,
    private refillPerSec: number,
    private now: () => number = Date.now
  ) {
    this.tokens = capacity
    this.last = now()
  }

  private refill(): void {
    const t = this.now()
    const add = ((t - this.last) / 1000) * this.refillPerSec
    if (add > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + add)
      this.last = t
    }
  }

  /** Takes `n` tokens if there are enough; false when the caller must wait. */
  tryTake(n = 1): boolean {
    this.refill()
    if (this.tokens < n) return false
    this.tokens -= n
    return true
  }

  /** True when `n` tokens could be taken right now (does not take them). */
  canTake(n = 1): boolean {
    this.refill()
    return this.tokens >= n
  }

  /** Milliseconds until `n` tokens are available (0 = now). */
  msUntil(n = 1): number {
    this.refill()
    if (this.tokens >= n) return 0
    return Math.ceil(((n - this.tokens) / this.refillPerSec) * 1000)
  }
}
