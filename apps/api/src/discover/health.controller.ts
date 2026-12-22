import { Controller, Get } from '@nestjs/common';
import { DiscoverService } from './discover.service';

/**
 * Public, for the scheduled ping in .github/workflows/keep-fresh.yml. The ping keeps the free
 * Render instance awake, so Discover refreshes and reminder emails keep running.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly discover: DiscoverService) {}

  @Get()
  async health() {
    return { ok: true, discoverFetchedAt: await this.discover.fetchedAt() };
  }
}
