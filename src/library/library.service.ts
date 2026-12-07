import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Library } from '../models/library.model';
import { CreateBookInputDto } from 'src/dto/CreateBookInputDto';
import { BookService } from 'src/book/book.service';
import { SupabaseAuthService } from 'src/auth/supabase-auth.service';
import type { Database } from 'src/database/supabase.types';

export type LibraryUpdateInput = {
  name?: string;
  description?: string | null;
  status?: string;
  is_private?: boolean | number;
  address?: string | null;
  thumbnail?: string | null;
};

@Injectable()
export class LibraryService {
  constructor(
    private readonly bookService: BookService,
    private readonly supabaseAuthService: SupabaseAuthService,
  ) {}

  async findAll(): Promise<Library[]> {
    return this.databaseAccessUnavailable();
  }

  async getLibraryByName(name: string): Promise<Library[]> {
    return this.databaseAccessUnavailable();
  }

  async getLibrary(userId: string, accessToken: string) {
    const client =
      this.supabaseAuthService.createAuthenticatedClient(accessToken);
    const { data: library, error } = await client
      .from('library')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new InternalServerErrorException(
        `Failed to retrieve user library: ${error.message}`,
      );
    }

    if (!library) {
      throw new NotFoundException(`Library for user ${userId} not found`);
    }

    const { data: requests, error: requestsError } = await client
      .from('library_access')
      .select('*')
      .eq('user_id', userId);

    if (requestsError) {
      throw new InternalServerErrorException(
        `Failed to retrieve user library requests: ${requestsError.message}`,
      );
    }

    return { ...library, requests };
  }

  async create(library: Partial<Library>): Promise<Library> {
    return this.databaseAccessUnavailable();
  }

  async update(
    id: number,
    userId: string,
    accessToken: string,
    updateData: LibraryUpdateInput,
  ) {
    const updates: Database['public']['Tables']['library']['Update'] = {};
    // todo: we have to do this better.
    if (updateData.name !== undefined) {
      updates.name = updateData.name;
    }
    if (updateData.description !== undefined) {
      updates.description = updateData.description;
    }
    if (updateData.status !== undefined) {
      updates.status = updateData.status;
    }
    if (updateData.is_private !== undefined) {
      const isPrivate =
        typeof updateData.is_private === 'boolean'
          ? Number(updateData.is_private)
          : updateData.is_private;
      if (isPrivate !== 0 && isPrivate !== 1) {
        throw new BadRequestException('is_private must be true, false, 0, or 1');
      }
      updates.is_private = isPrivate;
    }
    if (updateData.address !== undefined) {
      updates.address = updateData.address;
    }
    if (updateData.thumbnail !== undefined) {
      updates.thumbnail = updateData.thumbnail;
    }

    if (Object.keys(updates).length === 0) {
      throw new BadRequestException('At least one library field is required');
    }

    const { data: library, error } = await this.supabaseAuthService
      .createAuthenticatedClient(accessToken)
      .from('library')
      .update(updates)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new InternalServerErrorException(
        `Failed to update library: ${error.message}`,
      );
    }

    if (!library) {
      throw new NotFoundException(`Library with id ${id} not found`);
    }

    return library;
  }

  async remove(id: number): Promise<void> {
    return this.databaseAccessUnavailable();
  }

  async requestAccess(userId: number, libraryId: number) {
    return this.databaseAccessUnavailable();
  }

  async approveAccess(requestId: number, response: string) {
    return this.databaseAccessUnavailable();
  }

  /*
    * TODO:
    * USE THIS GUY TO GET THE USER ID FROM THE TOKEN
    * const payload = await this.jwtService.verifyAsync(token, {
    *   secret: jwtConstants.secret,
    * });
  */

  async getLibrariesRequests(libraryId: number) {
    return this.databaseAccessUnavailable();
  }

  /*
  * todo: 
  * function to get all the requests a user has made to see libraries.
  * should return list of library requests, approved and denied.
  */
  async getUserLibraryRequests(userId: number): Promise<any[]> {
    return this.databaseAccessUnavailable();
  }

  async updateLibraryThumbnail(libraryId: number, imageUrl: string): Promise<Library | null> {
    return this.databaseAccessUnavailable();
  }
  /** Process a Supabase book batch, retaining per-item success and failure results. */
  async processBookBatchWithReport(
    userId: string,
    libraryId: number,
    bookInputList: CreateBookInputDto[],
    accessToken: string,
  ) {
    return this.bookService.createBatch(
      userId,
      libraryId,
      bookInputList,
      accessToken,
    );
  }

  private databaseAccessUnavailable(): never {
    throw new ServiceUnavailableException(
      'This endpoint is unavailable until its data access is migrated to Supabase',
    );
  }
}