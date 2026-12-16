import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import pino from 'pino';
import { SupabaseAuthService } from './supabase-auth.service';

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly logger = pino({
    name: SupabaseAuthGuard.name,
    level: process.env.LOG_LEVEL || 'info',
  });

  constructor(private readonly authService: SupabaseAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user: SupabaseUser }>();
    const authHeader: string | undefined = request.headers?.authorization;
    const endpoint = `${request.method} ${request.originalUrl ?? request.url}`;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      this.logger.warn(
        {
          event: 'auth.guard.rejected',
          function: 'canActivate',
          guard: 'supabase',
          endpoint,
          reason: 'missing_bearer_token',
        },
        'Request authentication rejected',
      );
      throw new UnauthorizedException('Missing Bearer token');
    }

    const token = authHeader.slice(7).trim();
    try {
      request.user = await this.authService.verifyToken(token);
    } catch (error) {
      this.logger.warn(
        {
          event: 'auth.guard.rejected',
          function: 'canActivate',
          guard: 'supabase',
          endpoint,
          err: error,
        },
        'Request authentication rejected',
      );
      throw error;
    }

    this.logger.info(
      {
        event: 'auth.guard.accepted',
        function: 'canActivate',
        guard: 'supabase',
        endpoint,
        userId: request.user.id,
      },
      'Request authenticated',
    );
    return true;
  }
}
