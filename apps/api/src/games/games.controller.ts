import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import {
  type CreateGameInput,
  createGameSchema,
  type GameDetail,
  type GameSummary,
} from '@epickem/shared';
import type { AuthUser } from '../auth/auth-user';
import { isUniqueViolation } from '../auth/auth.service';
import { CurrentUser, Public } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { slugify } from '../tournaments/tournaments.service';

const GAME_SELECT = { id: true, slug: true, name: true } as const;
const STAT_SELECT = {
  id: true,
  key: true,
  label: true,
  type: true,
  scope: true,
  options: true,
} as const;

/**
 * Jeux et statistiques relevées à chaque manche (#13). Il n'y a pas de rôle global
 * (docs/technique/modele-donnees.md) : tout compte connecté déclare un jeu, et seul le compte
 * qui l'a déclaré le modifie ou le supprime. Les jeux du seed n'ont pas d'auteur : le seed les gère.
 */
@ApiTags('games')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller('games')
export class GamesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Jeux proposés dans le dashboard d'un tournoi, par ordre alphabétique. */
  @Public()
  @Get()
  list(): Promise<GameSummary[]> {
    return this.prisma.game.findMany({ select: GAME_SELECT, orderBy: { name: 'asc' } });
  }

  /** Le jeu, ses statistiques et leurs listes de valeurs (personnages, cartes…). */
  @Public()
  @Get(':slug')
  async detail(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthUser | undefined,
  ): Promise<GameDetail> {
    const game = await this.prisma.game.findUnique({
      where: { slug },
      select: {
        ...GAME_SELECT,
        createdById: true,
        stats: { select: STAT_SELECT, orderBy: { label: 'asc' } },
        _count: { select: { tournaments: true } },
      },
    });
    if (!game) throw new NotFoundException('Jeu introuvable');
    const { createdById, _count, ...rest } = game;
    return {
      ...rest,
      tournamentCount: _count.tournaments,
      canEdit: user !== undefined && createdById === user.id,
    };
  }

  /** Déclare un jeu et ses statistiques. */
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createGameSchema }) body: CreateGameInput,
  ): Promise<GameSummary> {
    return this.unique(() =>
      this.prisma.game.create({
        data: {
          name: body.name,
          slug: slugify(body.name),
          createdById: user.id,
          stats: { create: body.stats.map(({ id: _id, ...stat }) => newStat(stat)) },
        },
        select: GAME_SELECT,
      }),
    );
  }

  /**
   * Remplace le jeu par la déclaration reçue. Une statistique reprise (même `id`) garde sa clé,
   * donc les valeurs déjà relevées ; une statistique absente est retirée.
   */
  @Put(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: createGameSchema }) body: CreateGameInput,
  ): Promise<GameSummary> {
    await this.assertOwner(user.id, id);
    const kept = body.stats.flatMap((stat) => stat.id ?? []);
    return this.unique(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.gameStat.deleteMany({ where: { gameId: id, id: { notIn: kept } } });
        for (const { id: statId, ...stat } of body.stats) {
          if (statId) {
            // updateMany : une statistique d'un autre jeu n'est pas touchée.
            const { count } = await tx.gameStat.updateMany({
              where: { id: statId, gameId: id },
              data: stat,
            });
            if (count === 0) throw new NotFoundException('Statistique introuvable');
          } else {
            await tx.gameStat.create({ data: { ...newStat(stat), gameId: id } });
          }
        }
        return tx.game.update({
          where: { id },
          data: { name: body.name, slug: slugify(body.name) },
          select: GAME_SELECT,
        });
      }),
    );
  }

  /** Supprime un jeu qu'aucun tournoi ni aucune équipe n'utilise. */
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.assertOwner(user.id, id);
    const { _count } = await this.prisma.game.findUniqueOrThrow({
      where: { id },
      select: { _count: { select: { tournaments: true, teams: true } } },
    });
    if (_count.tournaments + _count.teams > 0) {
      throw new ConflictException('Ce jeu est utilisé par des tournois ou des équipes');
    }
    await this.prisma.game.delete({ where: { id } });
  }

  private async assertOwner(userId: string, gameId: string): Promise<void> {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      select: { createdById: true },
    });
    if (!game) throw new NotFoundException('Jeu introuvable');
    if (game.createdById !== userId) {
      throw new ForbiddenException('Seul le compte qui a déclaré ce jeu peut le modifier');
    }
  }

  /** Deux jeux, ou deux statistiques d'un jeu, ne partagent pas un nom. */
  private async unique<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException('Ce jeu ou cette statistique existe déjà');
      throw error;
    }
  }
}

function newStat(stat: Omit<CreateGameInput['stats'][number], 'id'>) {
  return { ...stat, key: slugify(stat.label) };
}
