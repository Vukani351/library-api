import {
  BadRequestException,
  InternalServerErrorException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export type ProfileUpdateData = {
  name?: string;
  email?: string;
  status?: string;
  address?: string;
};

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

    const { data: profile, error: profileError } = await this.createUserClient(
      data.session.access_token,
    )
      .from('profile')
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

  async getProfile(userId: string, accessToken: string) {
    const { data: profile, error } = await this.createUserClient(accessToken)
      .from('profile')
      .select('id, name, email, status, address, thumbnail')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw new InternalServerErrorException(
        `Failed to retrieve user profile: ${error.message}`,
      );
    }

    if (!profile) {
      throw new NotFoundException('User profile not found');
    }

    return profile;
  }

  async getAllProfiles(accessToken: string) {
    const { data: profiles, error } = await this.createUserClient(accessToken)
      .from('profile')
      .select('id, name, email, status, address, thumbnail');

    if (error) {
      throw new InternalServerErrorException(
        `Failed to retrieve user profiles: ${error.message}`,
      );
    }

    return profiles;
  }

  async updateProfile(
    userId: string,
    accessToken: string,
    updateData: ProfileUpdateData,
  ) {
    const updates: ProfileUpdateData = {};
    for (const field of ['name', 'status', 'address'] as const) {
      if (updateData[field] !== undefined) {
        updates[field] = updateData[field];
      }
    }

    if (updateData.email !== undefined) {
      const authUser = await this.updateAuthEmail(
        accessToken,
        updateData.email,
      );
      updates.email = authUser.email;
    }

    if (Object.keys(updates).length === 0) {
      throw new BadRequestException('At least one profile field is required');
    }

    const { data: profile, error } = await this.createUserClient(accessToken)
      .from('profile')
      .update(updates)
      .eq('id', userId)
      .select('id, name, email, status, address, thumbnail')
      .maybeSingle();

    if (error) {
      throw new InternalServerErrorException(
        `Failed to update user profile: ${error.message}`,
      );
    }

    if (!profile) {
      throw new NotFoundException('User profile not found');
    }

    return profile;
  }

  async updateProfileThumbnail(
    userId: string,
    accessToken: string,
    thumbnailUrl: string,
  ) {
    const { data: profile, error } = await this.createUserClient(accessToken)
      .from('profile')
      .update({ thumbnail: thumbnailUrl })
      .eq('id', userId)
      .select()
      .maybeSingle();

    if (error) {
      throw new InternalServerErrorException(
        `Failed to update profile thumbnail: ${error.message}`,
      );
    }

    if (!profile) {
      throw new NotFoundException('User profile not found');
    }

    return profile;
  }

  private async updateAuthEmail(accessToken: string, email: string) {
    const response = await fetch(
      `${this.url.replace(/\/+$/, '')}/auth/v1/user`,
      {
        method: 'PUT',
        headers: {
          apikey: this.key,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
      },
    );

    if (!response.ok) {
      const error = (await response.json()) as {
        message?: string;
        msg?: string;
      };

      if (response.status === 401) {
        throw new UnauthorizedException(
          error.message || error.msg || 'Invalid or expired access token',
        );
      }

      throw new BadRequestException(
        error.message || error.msg || 'Unable to update email',
      );
    }

    return (await response.json()) as { email: string };
  }

  private createUserClient(accessToken: string): SupabaseClient {
    return createClient(this.url, this.key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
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