import {
  Controller,
  Inject,
  Injectable,
  type MessageEvent,
  OnModuleDestroy,
  Query,
  Sse,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type Redis from 'ioredis';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';
import { z } from 'zod';
import { REDIS } from './core';
import { Public } from './auth';

const CHANNEL = 'kheldim:availability';

/**
 * Live court availability. Anything that takes or frees a court hour (app holds, counter
 * bookings, cancellations, expiries, blocks, price changes) announces the venue id on Redis, so
 * every API instance can push it to connected apps. Events carry no booking data: clients
 * refetch that venue's slots. Best effort; the apps still poll, so a missed event only delays.
 */
@Injectable()
export class AvailabilityFeed implements OnModuleDestroy {
  private readonly changes = new Subject<string>();
  private subscriber?: Redis;
  constructor(@Inject(REDIS) private redis: Redis) {}

  /** Call after the change is committed. Never throws. */
  announce(...venueIds: string[]) {
    for (const id of new Set(venueIds)) void this.redis.publish(CHANNEL, id).catch(() => undefined);
  }

  /** Venue ids as they change, shared by every open stream on this instance. */
  changed(): Observable<string> {
    if (!this.subscriber) {
      const subscriber = this.redis.duplicate();
      this.subscriber = subscriber;
      subscriber.on('message', (_channel: string, venueId: string) => this.changes.next(venueId));
      subscriber.on('error', () => undefined);
      subscriber.subscribe(CHANNEL).catch(() => {
        console.error('Live availability is unavailable; apps fall back to polling');
        subscriber.disconnect();
        this.subscriber = undefined;
      });
    }
    return this.changes.asObservable();
  }

  onModuleDestroy() {
    this.subscriber?.disconnect();
    this.changes.complete();
  }
}

@ApiTags('Catalog')
@Public()
@Controller()
export class AvailabilityController {
  constructor(@Inject(AvailabilityFeed) private feed: AvailabilityFeed) {}
  /**
   * Server-Sent Events. `availability` events carry a venue id whose court hours changed;
   * `ping` every 20 s keeps proxies from closing the connection. `venueIds` narrows the stream.
   */
  @Sse('availability/stream') stream(@Query() query: unknown): Observable<MessageEvent> {
    const { venueIds } = z
      .object({ venueIds: z.string().max(4000).optional() })
      .strict()
      .parse(query);
    const only = venueIds ? new Set(venueIds.split(',').filter(Boolean)) : null;
    return merge(
      this.feed.changed().pipe(
        filter((id) => !only || only.has(id)),
        map((id) => ({ type: 'availability', data: id })),
      ),
      interval(20000).pipe(map(() => ({ type: 'ping', data: '' }))),
    );
  }
}
