import {
  BadRequestException,
  InternalServerErrorException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

@Injectable()
export class SupabaseAuthService {
  private readonly supabase: SupabaseClient;
  private readonly url: string;
  private readonly key: string;

  constructor(private readonly configService: ConfigService) {
    const url = this.configService.get<string>('VITE_SUPABASE_URL');
    const key = this.configService.get<string>('VITE_SUPABASE_ANON_KEY');

    if (!url || !key) {
      throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set');
    }

    this.url = url;
    this.key = key;

    this.supabase = createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  async register(email: string, password: string, name?: string) {
    const { data, error } = await this.supabase.auth.signUp({
      email,
      password,
      options: {
        data: name ? { name } : undefined,
      },
    });

    if (error) {
      throw new BadRequestException(error.message);
    }

    return {
      user: data.user,
      session: data.session,
    };
  }

  async login(email: string, password: string) {
    const { data, error } = await this.supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user || !data.session) {
      throw new UnauthorizedException(
        error?.message || 'Login did not return an authenticated session',
      );
    }

    const userClient = createClient(this.url, this.key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${data.session.access_token}`,
        },
      },
    });

    const { data: profile, error: profileError } = await userClient
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileError) {
      throw new InternalServerErrorException(
        `Failed to retrieve user profile: ${profileError.message}`,
      );
    }

    return {
      session: data.session,
      profile,
    };
  }

  async verifyToken(accessToken: string) {
    const { data, error } = await this.supabase.auth.getUser(accessToken);

    if (error || !data.user) {
      throw new UnauthorizedException('Invalid or expired token');
    }

    return data.user;
  }

  async forgotPassword(email: string, redirectTo?: string) {
    const defaultRedirect =
      this.configService.get<string>('PASSWORD_RESET_REDIRECT_URL') ||
      undefined;

    const { error } = await this.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: redirectTo || defaultRedirect,
    });

    if (error) {
      throw new BadRequestException(error.message);
    }

    return {
      message: 'If an account exists for that email, a reset link has been sent.',
    };
  }

  async resetPassword(accessToken: string, newPassword: string) {
    const { data: userData, error: userError } =
      await this.supabase.auth.getUser(accessToken);

    if (userError || !userData.user) {
      throw new UnauthorizedException('Invalid or expired recovery token');
    }

    const response = await fetch(
      `${this.url.replace(/\/+$/, '')}/auth/v1/user`,
      {
        method: 'PUT',
        headers: {
          apikey: this.key,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: newPassword }),
      },
    );

    if (!response.ok) {
      const error = (await response.json()) as {
        message?: string;
        msg?: string;
      };

      if (response.status === 401) {
        throw new UnauthorizedException(
          error.message || error.msg || 'Invalid or expired recovery token',
        );
      }

      throw new BadRequestException(
        error.message || error.msg || 'Unable to update password',
      );
    }

    return {
      message: 'Password updated successfully.',
    };
  }
}