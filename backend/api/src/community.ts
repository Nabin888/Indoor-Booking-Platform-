import { Controller, Get, Post, Param, Req, Inject, ConflictException, Body } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { Database, ok } from './core';
import { Public, type AuthRequest } from './auth';
@ApiTags('Community')
@ApiBearerAuth()
@Controller('community')
export class CommunityController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('requests') async requests(@Req() req: AuthRequest) {
    return ok(
      (
        await this.db.matchRequest.findMany({
          where: { userId: req.user.id },
          select: { matchId: true },
          take: 100,
        })
      ).map((r) => r.matchId),
    );
  }
  @Public() @Get('matches') async matches() {
    return ok(
      await this.db.openMatch.findMany({
        where: { startsAt: { gt: new Date() } },
        orderBy: { startsAt: 'asc' },
        take: 50,
      }),
    );
  }
  @Post('matches/:id/join') async join(@Param('id') id: string, @Req() req: AuthRequest) {
    const match = await this.db.openMatch.findUnique({ where: { id } });
    if (!match || match.startsAt <= new Date() || match.joined >= match.capacity)
      throw new ConflictException('This match is no longer accepting requests');
    const request = await this.db.matchRequest.upsert({
      where: { matchId_userId: { matchId: id, userId: req.user.id } },
      update: {},
      create: { matchId: id, userId: req.user.id },
    });
    return ok({ status: request.status });
  }
  @Post('matches') async create(@Body() body: unknown, @Req() req: AuthRequest) {
    const input = z
      .object({
        title: z.string().trim().min(4).max(80),
        sportId: z.string().min(1),
        venue: z.string().trim().min(4).max(150),
        startsAt: z
          .string()
          .datetime({ offset: true })
          .refine((s) => new Date(s) > new Date()),
        fee: z.number().int().min(0).max(1000000),
        capacity: z.number().int().min(2).max(50),
        skill: z.string().max(40),
        description: z.string().max(500),
      })
      .strict()
      .parse(body);
    const sport = await this.db.sport.findUnique({ where: { id: input.sportId } });
    if (!sport) throw new ConflictException('Choose a valid sport');
    const user = await this.db.user.findUniqueOrThrow({ where: { id: req.user.id } });
    return ok(
      await this.db.openMatch.create({
        data: {
          ...input,
          id: crypto.randomUUID(),
          host: user.name,
          joined: 1,
          startsAt: new Date(input.startsAt),
        },
      }),
    );
  }
}
