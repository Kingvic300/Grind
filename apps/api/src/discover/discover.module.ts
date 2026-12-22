import { Module } from '@nestjs/common';
import { DiscoverController } from './discover.controller';
import { DiscoverService } from './discover.service';
import { HealthController } from './health.controller';

@Module({ controllers: [DiscoverController, HealthController], providers: [DiscoverService], exports: [DiscoverService] })
export class DiscoverModule {}
