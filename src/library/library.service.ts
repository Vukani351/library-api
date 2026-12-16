import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Library } from '../models/library.model';
import { CreateBookInputDto } from 'src/dto/CreateBookInputDto';
import { BookService } from 'src/book/book.service';
import { SupabaseAuthService } from 'src/auth/supabase-auth.service';
import type { Database } from 'src/database/supabase.types';
import pino from 'pino';

type LibraryRow = Database['public']['Tables']['library']['Row'];
type LibraryAccessRow = Database['public']['Tables']['library_access']['Row'];
type RequesterProfile = Pick<
  Database['public']['Tables']['profiles']['Row'],
  'id' | 'display_name'
>;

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
  private readonly logger = pino({
    name: LibraryService.name,
    level: process.env.LOG_LEVEL || 'info',
  });

  constructor(
    private readonly bookService: BookService,
    private readonly supabaseAuthService: SupabaseAuthService,
  ) {}

  async findAll(accessToken: string): Promise<LibraryRow[]> {
    this.logger.info(
      { event: 'library.list.started', function: 'findAll' },
      'Library list started',
    );

    try {
      const { data: libraries, error } = await this.supabaseAuthService
        .createAuthenticatedClient(accessToken)
        .from('library')
        .select('*');

      if (error) {
        throw new InternalServerErrorException(
          `Failed to retrieve libraries: ${error.message}`,
        );
      }

      this.logger.info(
        {
          event: 'library.list.succeeded',
          function: 'findAll',
          resultCount: libraries.length,
        },
        'Library list succeeded',
      );
      return libraries;
    } catch (error) {
      this.logFailure('library.list.failed', 'Library list failed', error, {
        function: 'findAll',
      });
      throw error;
    }
  }

  async getLibraryByName(
    name: string,
    userId: string,
    accessToken: string,
  ) {
    this.logger.info(
      {
        event: 'library.search.started',
        function: 'getLibraryByName',
        name,
        userId,
      },
      'Library search started',
    );

    try {
      const { data: libraries, error } = await this.supabaseAuthService
        .createAuthenticatedClient(accessToken)
        .from('library')
        .select('*')
        .ilike('name', `%${name}%`)
        .neq('user_id', userId);

      if (error) {
        throw new InternalServerErrorException(
          `Failed to search libraries: ${error.message}`,
        );
      }

      this.logger.info(
        {
          event: 'library.search.succeeded',
          function: 'getLibraryByName',
          name,
          userId,
          resultCount: libraries.length,
        },
        'Library search succeeded',
      );
      return libraries;
    } catch (error) {
      this.logFailure('library.search.failed', 'Library search failed', error, {
        function: 'getLibraryByName',
        name,
        userId,
      });
      throw error;
    }
  }

  async getLibrary(userId: string, accessToken: string) {
    this.logger.info(
      { event: 'library.get.started', function: 'getLibrary', userId },
      'Get library started',
    );

    try {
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

      this.logger.info(
        {
          event: 'library.get.succeeded',
          function: 'getLibrary',
          userId,
          libraryId: library.id,
          requestCount: requests.length,
        },
        'Get library succeeded',
      );
      return { ...library, requests };
    } catch (error) {
      this.logFailure('library.get.failed', 'Get library failed', error, {
        function: 'getLibrary',
        userId,
      });
      throw error;
    }
  }

  async create(
    library: Partial<Library>,
    userId: string,
    accessToken: string,
  ): Promise<LibraryRow> {
    const name = library.name?.trim();
    if (!name) {
      throw new BadRequestException('Library name is required');
    }

    const isPrivate =
      typeof library.is_private === 'boolean'
        ? Number(library.is_private)
        : (library.is_private ?? 1);
    if (isPrivate !== 0 && isPrivate !== 1) {
      throw new BadRequestException('is_private must be true, false, 0, or 1');
    }

    this.logger.info(
      { event: 'library.create.started', function: 'create', userId },
      'Library creation started',
    );

    try {
      const values: Database['public']['Tables']['library']['Insert'] = {
        name,
        user_id: userId,
        description: library.description ?? null,
        status: library.status ?? 'active',
        is_private: isPrivate,
        address: library.address ?? null,
        thumbnail: library.thumbnail ?? null,
      };
      const { data: createdLibrary, error } = await this.supabaseAuthService
        .createAuthenticatedClient(accessToken)
        .from('library')
        .insert(values)
        .select('*')
        .single();

      if (error) {
        throw new InternalServerErrorException(
          `Failed to create library: ${error.message}`,
        );
      }

      this.logger.info(
        {
          event: 'library.create.succeeded',
          function: 'create',
          userId,
          libraryId: createdLibrary.id,
        },
        'Library created',
      );
      return createdLibrary;
    } catch (error) {
      this.logFailure('library.create.failed', 'Library creation failed', error, {
        function: 'create',
        userId,
      });
      throw error;
    }
  }

  async update(
    id: number,
    userId: string,
    accessToken: string,
    updateData: LibraryUpdateInput,
  ) {
    this.logger.info(
      {
        event: 'library.update.started',
        function: 'update',
        userId,
        libraryId: id,
      },
      'Update library started',
    );

    try {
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
          throw new BadRequestException(
            'is_private must be true, false, 0, or 1',
          );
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

      this.logger.info(
        {
          event: 'library.update.succeeded',
          function: 'update',
          userId,
          libraryId: id,
        },
        'Update library succeeded',
      );
      return library;
    } catch (error) {
      this.logFailure('library.update.failed', 'Update library failed', error, {
        function: 'update',
        userId,
        libraryId: id,
      });
      throw error;
    }
  }

  async remove(id: number, userId: string, accessToken: string): Promise<void> {
    this.logger.info(
      { event: 'library.remove.started', function: 'remove', userId, libraryId: id },
      'Library removal started',
    );

    try {
      const { data: removedLibrary, error } = await this.supabaseAuthService
        .createAuthenticatedClient(accessToken)
        .from('library')
        .delete()
        .eq('id', id)
        .eq('user_id', userId)
        .select('id')
        .maybeSingle();

      if (error) {
        throw new InternalServerErrorException(
          `Failed to remove library: ${error.message}`,
        );
      }
      if (!removedLibrary) {
        throw new NotFoundException(`Library with id ${id} not found`);
      }

      this.logger.info(
        { event: 'library.remove.succeeded', function: 'remove', userId, libraryId: id },
        'Library removed',
      );
    } catch (error) {
      this.logFailure('library.remove.failed', 'Library removal failed', error, {
        function: 'remove',
        userId,
        libraryId: id,
      });
      throw error;
    }
  }

  async requestAccess(userId: string, libraryId: number, accessToken: string) {
    this.logger.info(
      {
        event: 'library.access_request.started',
        function: 'requestAccess',
        userId,
        libraryId,
      },
      'Library access request started',
    );

    try {
      const client =
        this.supabaseAuthService.createAuthenticatedClient(accessToken);
      const { data: library, error: libraryError } = await client
        .from('library')
        .select('id, user_id')
        .eq('id', libraryId)
        .maybeSingle();

      if (libraryError) {
        throw new InternalServerErrorException(
          `Failed to retrieve requested library: ${libraryError.message}`,
        );
      }
      if (!library) {
        throw new NotFoundException(`Library with id ${libraryId} not found`);
      }

      const { data: existingRequest, error: existingRequestError } =
        await client
          .from('library_access')
          .select('*')
          .eq('user_id', userId)
          .eq('library_id', libraryId)
          .limit(1)
          .maybeSingle();

      if (existingRequestError) {
        throw new InternalServerErrorException(
          `Failed to check existing library access request: ${existingRequestError.message}`,
        );
      }
      if (existingRequest) {
        this.logger.info(
          {
            event: 'library.access_request.already_exists',
            function: 'requestAccess',
            userId,
            libraryId,
            requestId: existingRequest.id,
            status: existingRequest.status,
          },
          'Library access request already exists',
        );
        return existingRequest;
      }

      const { data: request, error: insertError } = await client
        .from('library_access')
        .insert({
          user_id: userId,
          library_id: libraryId,
          owner_id: library.user_id,
          status: 'pending',
          requested_at: new Date().toISOString(),
        })
        .select('*')
        .single();

      if (insertError) {
        if (insertError.code === '23505') {
          throw new ConflictException(
            'A library access request already exists',
          );
        }
        throw new InternalServerErrorException(
          `Failed to create library access request: ${insertError.message}`,
        );
      }

      this.logger.info(
        {
          event: 'library.access_request.succeeded',
          function: 'requestAccess',
          userId,
          libraryId,
          ownerId: library.user_id,
          requestId: request.id,
        },
        'Library access request created',
      );
      return request;
    } catch (error) {
      this.logFailure(
        'library.access_request.failed',
        'Library access request failed',
        error,
        { function: 'requestAccess', userId, libraryId },
      );
      throw error;
    }
  }

  async approveAccess(
    requestId: number,
    response: string,
    userId: string,
    accessToken: string,
  ): Promise<LibraryAccessRow> {
    if (response !== 'approved' && response !== 'rejected') {
      throw new BadRequestException('Response must be approved or rejected');
    }

    this.logger.info(
      {
        event: 'library.access_request.respond.started',
        function: 'approveAccess',
        userId,
        requestId,
        response,
      },
      'Library access request response started',
    );

    try {
      const client =
        this.supabaseAuthService.createAuthenticatedClient(accessToken);
      const { data: request, error: requestError } = await client
        .from('library_access')
        .select('*')
        .eq('id', requestId)
        .maybeSingle();

      if (requestError) {
        throw new InternalServerErrorException(
          `Failed to retrieve library access request: ${requestError.message}`,
        );
      }
      if (!request) {
        throw new NotFoundException('Library access request not found');
      }
      if (request.owner_id !== userId) {
        throw new ForbiddenException(
          'Only the library owner can respond to access requests',
        );
      }

      const { data: updatedRequest, error } = await client
        .from('library_access')
        .update({
          status: response,
          approved_at: new Date().toISOString(),
        })
        .eq('id', requestId)
        .eq('owner_id', userId)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new InternalServerErrorException(
          `Failed to respond to library access request: ${error.message}`,
        );
      }
      if (!updatedRequest) {
        throw new NotFoundException('Library access request not found');
      }

      this.logger.info(
        {
          event: 'library.access_request.respond.succeeded',
          function: 'approveAccess',
          userId,
          requestId,
          response,
        },
        'Library access request response saved',
      );
      return updatedRequest;
    } catch (error) {
      this.logFailure(
        'library.access_request.respond.failed',
        'Library access request response failed',
        error,
        { function: 'approveAccess', userId, requestId },
      );
      throw error;
    }
  }

  /*
    * TODO:
    * USE THIS GUY TO GET THE USER ID FROM THE TOKEN
    * const payload = await this.jwtService.verifyAsync(token, {
    *   secret: jwtConstants.secret,
    * });
  */

  async getLibrariesRequests(
    libraryId: number,
    userId: string,
    accessToken: string,
  ) {
    this.logger.info(
      {
        event: 'library.access_requests.list.started',
        function: 'getLibrariesRequests',
        userId,
        libraryId,
      },
      'Library access request list started',
    );

    try {
      const client =
        this.supabaseAuthService.createAuthenticatedClient(accessToken);
      const { data: library, error: libraryError } = await client
        .from('library')
        .select('id, user_id')
        .eq('id', libraryId)
        .maybeSingle();

      if (libraryError) {
        throw new InternalServerErrorException(
          `Failed to retrieve library: ${libraryError.message}`,
        );
      }
      if (!library) {
        throw new NotFoundException(`Library with id ${libraryId} not found`);
      }
      if (library.user_id !== userId) {
        throw new ForbiddenException(
          'Only the library owner can view access requests',
        );
      }

      const { data: requests, error } = await client
        .from('library_access')
        .select('*');

      if (error) {
        throw new InternalServerErrorException(
          `Failed to retrieve library access requests: ${error.message}`,
        );
      }

      const requesterIds = [...new Set(requests.map(({ user_id }) => user_id))];
      let profiles: RequesterProfile[] = [];
      if (requesterIds.length) {
        const { data, error: profilesError } = await client
          .from('profiles')
          .select('id, display_name')
          .in('id', requesterIds);

        if (profilesError) {
          throw new InternalServerErrorException(
            `Failed to retrieve access request users: ${profilesError.message}`,
          );
        }
        profiles = data;
      }

      const profilesById = new Map<string, RequesterProfile>(
        profiles.map((profile) => [profile.id, profile]),
      );

      const result = requests.map((request) => {
        const profile = profilesById.get(request.user_id);
        return {
          ...request,
          name: profile?.display_name ?? null,
        };
      });

      console.log("getLibrariesRequests: ", requests)
      // this.logger.info(
      //   {
      //     event: 'library.access_requests.list.succeeded',
      //     function: 'getLibrariesRequests',
      //     userId,
      //     libraryId,
      //     resultCount: result.length,
      //   },
      //   'Library access request list succeeded',
      // );
      return result;
    } catch (error) {
      this.logFailure(
        'library.access_requests.list.failed',
        'Library access request list failed',
        error,
        { function: 'getLibrariesRequests', userId, libraryId },
      );
      throw error;
    }
  }

  /*
  * todo: 
  * function to get all the requests a user has made to see libraries.
  * should return list of library requests, approved and denied.
  */
  async getUserLibraryRequests(userId: string, accessToken: string) {
    this.logger.info(
      {
        event: 'library.user_access_requests.list.started',
        function: 'getUserLibraryRequests',
        userId,
      },
      'User library access request list started',
    );

    try {
      const client = this.supabaseAuthService.createAuthenticatedClient(accessToken);
      const { data: requests, error } = await client
        .from('library_access')
        .select('*')
        .eq('user_id', userId);

      if (error) {
        throw new InternalServerErrorException(
          `Failed to retrieve user library access requests: ${error.message}`,
        );
      }
      if (requests.length === 0) {
        return [];
      }

      const libraryIds = [...new Set(requests.map(({ library_id }) => library_id))];
      const ownerIds = [...new Set(requests.map(({ owner_id }) => owner_id))];
      const [{ data: libraries, error: librariesError }, { data: profiles, error: profilesError }] =
        await Promise.all([
          client.from('library').select('id, name, thumbnail').in('id', libraryIds),
          client
            .from('profiles')
            .select('id, display_name, phone, avatar_url')
            .in('id', ownerIds),
        ]);

      if (librariesError) {
        throw new InternalServerErrorException(
          `Failed to retrieve requested libraries: ${librariesError.message}`,
        );
      }
      if (profilesError) {
        throw new InternalServerErrorException(
          `Failed to retrieve library owners: ${profilesError.message}`,
        );
      }

      const librariesById = new Map(
        (libraries ?? []).map((library) => [library.id, library]),
      );
      const profilesById = new Map(
        (profiles ?? []).map((profile) => [profile.id, profile]),
      );
      const result = requests.map((request) => {
        const library = librariesById.get(request.library_id);
        const owner = profilesById.get(request.owner_id);

        this.logger.info({
          library: library,
          owner: owner,
          request:request
        });

        return {
          ...request,
          library_name: library?.name ?? null,
          thumbnail: library?.thumbnail ?? null,
          owner_thumbnail: owner?.avatar_url ?? null,
          owner_name: owner?.display_name ?? null,
          owner_phone: owner?.phone ?? null,
        };
      });

      this.logger.info(
        {
          event: 'library.user_access_requests.list.succeeded',
          function: 'getUserLibraryRequests',
          userId,
          resultCount: result.length,
        },
        'User library access request list succeeded',
      );
      return result;
    } catch (error) {
      this.logFailure(
        'library.user_access_requests.list.failed',
        'User library access request list failed',
        error,
        { function: 'getUserLibraryRequests', userId },
      );
      throw error;
    }
  }

  async updateLibraryThumbnail(
    libraryId: number,
    imageUrl: string,
    userId: string,
    accessToken: string,
  ): Promise<LibraryRow> {
    if (!imageUrl.trim()) {
      throw new BadRequestException('Library thumbnail URL is required');
    }

    this.logger.info(
      {
        event: 'library.thumbnail_update.started',
        function: 'updateLibraryThumbnail',
        userId,
        libraryId,
      },
      'Library thumbnail update started',
    );

    try {
      const { data: library, error } = await this.supabaseAuthService
        .createAuthenticatedClient(accessToken)
        .from('library')
        .update({ thumbnail: imageUrl })
        .eq('id', libraryId)
        .eq('user_id', userId)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new InternalServerErrorException(
          `Failed to update library thumbnail: ${error.message}`,
        );
      }
      if (!library) {
        throw new NotFoundException(`Library with id ${libraryId} not found`);
      }

      this.logger.info(
        {
          event: 'library.thumbnail_update.succeeded',
          function: 'updateLibraryThumbnail',
          userId,
          libraryId,
        },
        'Library thumbnail updated',
      );
      return library;
    } catch (error) {
      this.logFailure(
        'library.thumbnail_update.failed',
        'Library thumbnail update failed',
        error,
        { function: 'updateLibraryThumbnail', userId, libraryId },
      );
      throw error;
    }
  }
  /** Process a Supabase book batch, retaining per-item success and failure results. */
  async processBookBatchWithReport(
    userId: string,
    libraryId: number,
    bookInputList: CreateBookInputDto[],
    accessToken: string,
  ) {
    this.logger.info(
      {
        event: 'library.book_batch.started',
        function: 'processBookBatchWithReport',
        userId,
        libraryId,
        bookCount: bookInputList.length,
      },
      'Library book batch started',
    );

    try {
      const result = await this.bookService.createBatch(
        userId,
        libraryId,
        bookInputList,
        accessToken,
      );
      if (result.summary.failureCount > 0) {
        this.logger.error(
          {
            event: 'library.book_batch.partial_failure',
            function: 'processBookBatchWithReport',
            userId,
            libraryId,
            ...result.summary,
            failureReasons: result.failures.map(({ error }) => error),
          },
          'Some books in the batch failed',
        );
      }
      this.logger.info(
        {
          event: 'library.book_batch.succeeded',
          function: 'processBookBatchWithReport',
          userId,
          libraryId,
          ...result.summary,
        },
        'Library book batch completed',
      );
      return result;
    } catch (error) {
      this.logFailure(
        'library.book_batch.failed',
        'Library book batch failed',
        error,
        {
          function: 'processBookBatchWithReport',
          userId,
          libraryId,
          bookCount: bookInputList.length,
        },
      );
      throw error;
    }
  }

  private logFailure(
    event: string,
    message: string,
    error: unknown,
    context: Record<string, string | number>,
  ) {
    this.logger.error({ event, ...context, err: error }, message);
  }
}