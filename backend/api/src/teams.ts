import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Database, ok } from './core';
import { type AuthRequest } from './auth';
import { enqueuePush } from './push-events';
@ApiTags('Teams')
@ApiBearerAuth()
@Controller('teams')
export class TeamsController {
  constructor(@Inject(Database) private db: Database) {}
  private async member(teamId: string, userId: string) {
    const member = await this.db.teamMember.findUnique({
      where: { teamId_userId: { teamId, userId } },
    });
    if (!member) throw new ForbiddenException('Join this team to access its conversation');
    return member;
  }
  @Get() async list(@Req() req: AuthRequest) {
    const rows = await this.db.team.findMany({
      where: { members: { some: { userId: req.user.id } } },
      include: { _count: { select: { members: true } } },
      take: 100,
    });
    return ok(
      rows.map((t) => ({
        id: t.id,
        name: t.name,
        members: t._count.members,
        wins: 0,
        matches: 0,
        inviteCode: t.inviteCode,
      })),
    );
  }
  @Post() async create(@Req() req: AuthRequest, @Body() body: unknown) {
    const input = z
      .object({ name: z.string().trim().min(3).max(60), sportId: z.string().min(1).max(60) })
      .strict()
      .parse(body);
    if (!(await this.db.sport.findUnique({ where: { id: input.sportId } })))
      throw new NotFoundException('Sport not found');
    return ok(
      await this.db.team.create({
        data: {
          ...input,
          inviteCode: randomBytes(16).toString('hex'),
          members: { create: { userId: req.user.id, captain: true } },
        },
      }),
    );
  }
  @Post('join') async join(@Req() req: AuthRequest, @Body() body: unknown) {
    const { code } = z
      .object({ code: z.string().length(32) })
      .strict()
      .parse(body);
    const team = await this.db.team.findUnique({ where: { inviteCode: code } });
    if (!team) throw new NotFoundException('Invite code not found');
    await this.db.teamMember.upsert({
      where: { teamId_userId: { teamId: team.id, userId: req.user.id } },
      update: {},
      create: { teamId: team.id, userId: req.user.id },
    });
    return ok({ id: team.id });
  }
  @Get(':id/messages') async messages(@Req() req: AuthRequest, @Param('id') id: string) {
    z.string().uuid().parse(id);
    await this.member(id, req.user.id);
    const rows = await this.db.teamMessage.findMany({
      where: { teamId: id },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return ok(
      rows.reverse().map((m) => ({
        id: m.id,
        userId: m.userId,
        sender: m.user.name,
        text: m.text,
        createdAt: m.createdAt,
      })),
    );
  }
  @Post(':id/messages') async send(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    z.string().uuid().parse(id);
    await this.member(id, req.user.id);
    const { text } = z
      .object({ text: z.string().trim().min(1).max(2000) })
      .strict()
      .parse(body);
    const message = await this.db.$transaction(async (tx) => {
      const message = await tx.teamMessage.create({
        data: { teamId: id, userId: req.user.id, text },
      });
      const recipients = await tx.teamMember.findMany({
        where: { teamId: id, userId: { not: req.user.id } },
        select: { userId: true },
      });
      for (const recipient of recipients)
        await enqueuePush(tx, {
          userId: recipient.userId,
          reference: `team-message:${message.id}:${recipient.userId}`,
          type: 'chat_message',
          targetId: id,
          title: 'New team message',
          body: 'You have a new message in Keldim. Open the app to read it.',
        });
      return message;
    });
    return ok(message);
  }
}
