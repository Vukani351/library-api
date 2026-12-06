import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { SupabaseAuthService } from './supabase-auth.service';

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseAuthGuard.name);

  constructor(private readonly authService: SupabaseAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user: SupabaseUser }>();
    const authHeader: string | undefined = request.headers?.authorization;
    const endpoint = `${request.method} ${request.originalUrl ?? request.url}`;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      this.logger.warn(
        `Supabase authentication rejected for ${endpoint}: missing Bearer token`,
      );
      throw new UnauthorizedException('Missing Bearer token');
    }

    const token = authHeader.slice(7).trim();
    try {
      request.user = await this.authService.verifyToken(token);
    } catch (error) {
      this.logger.warn(
        `Supabase authentication rejected for ${endpoint}: ${
          error instanceof Error ? error.message : 'Unknown authentication error'
        }`,
      );
      throw error;
    }

    return true;
  }
}