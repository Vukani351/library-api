import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseAuthService } from 'src/auth/supabase-auth.service';
import {
  CreateWishlistBookDto,
  CreateWishlistDto,
} from 'src/dto/CreateWishlistDto';
import { UpdateWishlistDto } from 'src/dto/UpdateWishlistDto';
import type {
  BookCreateData,
  BookRow,
  BookUpdateData,
  HandoverStatus,
  HandoverType,
  WishlistBookWithBook,
  WishlistRow,
  WishlistWithBooks,
} from 'src/database/supabase.types';
import type { Database } from 'src/database/supabase.types';
import type { CreateBookInputDto } from 'src/dto/CreateBookInputDto';
import pino from 'pino';

function logBookOperation(
  _target: object,
  propertyKey: string | symbol,
  descriptor: PropertyDescriptor,
) {
  const method = descriptor.value as (...args: unknown[]) => Promise<unknown>;

  descriptor.value = async function (
    this: { logger: ReturnType<typeof pino> },
    ...args: unknown[]
  ) {
    const functionName = String(propertyKey);
    const startedAt = Date.now();
    this.logger.info(
      {
        event: 'book.service.operation.started',
        function: functionName,
      },
      'Book service operation started',
    );

    try {
      const result = await Reflect.apply(method, this, args);
      this.logger.info(
        {
          event: 'book.service.operation.succeeded',
          function: functionName,
          durationMs: Date.now() - startedAt,
        },
        'Book service operation succeeded',
      );
      return result;
    } catch (error) {
      this.logger.error(
        {
          event: 'book.service.operation.failed',
          function: functionName,
          durationMs: Date.now() - startedAt,
          err: error,
        },
        'Book service operation failed',
      );
      throw error;
    }
  };
}

@Injectable()
export class BookService {
  private readonly logger = pino({
    name: BookService.name,
    level: process.env.LOG_LEVEL || 'info',
  });

  constructor(private readonly supabaseAuthService: SupabaseAuthService) {}

  private client(accessToken: string): SupabaseClient<Database> {
    return this.supabaseAuthService.createAuthenticatedClient(accessToken);
  }

  private timestamp(value?: string | Date | null): string | null {
    if (value instanceof Date) {
      return value.toISOString();
    }
    return value ?? null;
  }

  private throwDatabaseError(
    error: { code?: string; message: string },
    context: string,
  ): never {
    if (error.code === '23505') {
      throw new ConflictException(error.message);
    }

    if (error.code === '23503') {
      throw new BadRequestException(error.message);
    }

    throw new InternalServerErrorException(`${context}: ${error.message}`);
  }

  private async getBook(client: SupabaseClient<Database>, bookId: number) {
    const { data: book, error } = await client
      .from('book')
      .select('*')
      .eq('id', bookId)
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve book');
    }
    if (!book) {
      throw new NotFoundException(`Book with id ${bookId} not found`);
    }
    return book;
  }

  private async getOwnedWishlist(
    client: SupabaseClient<Database>,
    wishlistId: number,
    userId: string,
  ) {
    const { data: wishlist, error } = await client
      .from('wishlist')
      .select('*')
      .eq('id', wishlistId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve wishlist');
    }
    if (!wishlist) {
      throw new NotFoundException('Wishlist not found');
    }
    return wishlist;
  }

  private async addWishlistBooks(
    client: SupabaseClient<Database>,
    wishlists: WishlistRow[],
  ): Promise<WishlistWithBooks[]> {
    if (wishlists.length === 0) {
      return [];
    }

    const wishlistIds = wishlists.map(({ id }) => id);
    const { data: items, error: itemError } = await client
      .from('wishlist_book')
      .select('*')
      .in('wishlist_id', wishlistIds);

    if (itemError) {
      this.throwDatabaseError(itemError, 'Failed to retrieve wishlist books');
    }

    const bookIds = [...new Set((items ?? []).map(({ book_id }) => book_id))];
    const { data: books, error: bookError } = bookIds.length
      ? await client.from('book').select('*').in('id', bookIds)
      : { data: [], error: null };

    if (bookError) {
      this.throwDatabaseError(bookError, 'Failed to retrieve wishlist books');
    }

    const booksById = new Map<number, BookRow>();
    for (const book of books ?? []) {
      booksById.set(book.id, book);
    }
    const itemsByWishlistId = new Map<number, WishlistBookWithBook[]>();

    for (const item of items ?? []) {
      const book = booksById.get(item.book_id);
      if (!book) {
        throw new NotFoundException(
          'A book associated with this wishlist was not found',
        );
      }

      const wishlistItems = itemsByWishlistId.get(item.wishlist_id) ?? [];
      wishlistItems.push({ ...item, book });
      itemsByWishlistId.set(item.wishlist_id, wishlistItems);
    }

    return wishlists.map((wishlist) => ({
      ...wishlist,
      wishlist_books: itemsByWishlistId.get(wishlist.id) ?? [],
    }));
  }

  @logBookOperation
  async createWishlist(
    userId: string,
    wishlistData: CreateWishlistDto,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    const wishlistBooks = wishlistData.wishlist_book ?? [];
    const bookIds = wishlistBooks.map(({ book_id }) => book_id);

    if (new Set(bookIds).size !== bookIds.length) {
      throw new BadRequestException(
        'A book can only be added once to a wishlist',
      );
    }

    if (bookIds.length > 0) {
      const { data: books, error } = await client
        .from('book')
        .select('id')
        .in('id', bookIds);

      if (error) {
        this.throwDatabaseError(error, 'Failed to validate wishlist books');
      }
      if ((books ?? []).length !== bookIds.length) {
        throw new NotFoundException('One or more books were not found');
      }
    }

    const { data: wishlist, error: wishlistError } = await client
      .from('wishlist')
      .insert({
        user_id: userId,
        name: wishlistData.name,
        description: wishlistData.description,
        accessibility: wishlistData.accessibility ?? false,
      })
      .select()
      .single();

    if (wishlistError) {
      this.throwDatabaseError(wishlistError, 'Failed to create wishlist');
    }

    const { data: createdBooks, error: booksError } = wishlistBooks.length
      ? await client
          .from('wishlist_book')
          .insert(
            wishlistBooks.map(({ book_id, category }) => ({
              wishlist_id: wishlist.id,
              book_id,
              category,
            })),
          )
          .select()
      : { data: [], error: null };

    if (booksError) {
      const { error: rollbackError } = await client
        .from('wishlist')
        .delete()
        .eq('id', wishlist.id);

      if (rollbackError) {
        throw new InternalServerErrorException(
          `Failed to add wishlist books (${booksError.message}) and to roll back the wishlist (${rollbackError.message})`,
        );
      }
      this.throwDatabaseError(booksError, 'Failed to add wishlist books');
    }

    return { wishlist, wishlist_book: createdBooks ?? [] };
  }

  @logBookOperation
  async createWishlistBook(
    wishlistId: number,
    userId: string,
    wishlistBookData: CreateWishlistBookDto,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    await this.getOwnedWishlist(client, wishlistId, userId);
    await this.getBook(client, wishlistBookData.book_id);

    const { data: existingItem, error: existingError } = await client
      .from('wishlist_book')
      .select('id')
      .eq('wishlist_id', wishlistId)
      .eq('book_id', wishlistBookData.book_id)
      .maybeSingle();

    if (existingError) {
      this.throwDatabaseError(existingError, 'Failed to check wishlist book');
    }
    if (existingItem) {
      throw new ConflictException('Book is already in this wishlist');
    }

    const { data: item, error } = await client
      .from('wishlist_book')
      .insert({
        wishlist_id: wishlistId,
        book_id: wishlistBookData.book_id,
        category: wishlistBookData.category,
      })
      .select()
      .single();

    if (error) {
      this.throwDatabaseError(error, 'Failed to add book to wishlist');
    }
    return item;
  }

  @logBookOperation
  async getWishlist(
    wishlistId: number,
    userId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    const wishlist = await this.getOwnedWishlist(client, wishlistId, userId);
    const [wishlistWithBooks] = await this.addWishlistBooks(client, [wishlist]);
    return wishlistWithBooks;
  }

  @logBookOperation
  async updateWishlist(
    wishlistId: number,
    userId: string,
    updateData: UpdateWishlistDto,
    accessToken: string,
  ) {
    if (Object.keys(updateData).length === 0) {
      throw new BadRequestException('At least one wishlist field is required');
    }

    const client = this.client(accessToken);
    await this.getOwnedWishlist(client, wishlistId, userId);
    const { data: wishlist, error } = await client
      .from('wishlist')
      .update(updateData)
      .eq('id', wishlistId)
      .eq('user_id', userId)
      .select()
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to update wishlist');
    }
    if (!wishlist) {
      throw new NotFoundException('Wishlist not found');
    }
    return wishlist;
  }

  @logBookOperation
  async deactivateWishlist(
    wishlistId: number,
    userId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    await this.getOwnedWishlist(client, wishlistId, userId);
    const { data: wishlist, error } = await client
      .from('wishlist')
      .update({ status: 'inactive' })
      .eq('id', wishlistId)
      .eq('user_id', userId)
      .select()
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to deactivate wishlist');
    }
    if (!wishlist) {
      throw new NotFoundException('Wishlist not found');
    }
    return wishlist;
  }

  @logBookOperation
  async getWishlists(userId: string, accessToken: string) {
    const client = this.client(accessToken);
    const { data: wishlists, error } = await client
      .from('wishlist')
      .select('*')
      .eq('user_id', userId);

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve wishlists');
    }
    return this.addWishlistBooks(client, wishlists ?? []);
  }

  @logBookOperation
  async deleteWishlistItem(
    wishlistId: number,
    wishlistItemId: number,
    userId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    await this.getOwnedWishlist(client, wishlistId, userId);
    const { data: item, error } = await client
      .from('wishlist_book')
      .delete()
      .eq('id', wishlistItemId)
      .eq('wishlist_id', wishlistId)
      .select()
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to delete wishlist book');
    }
    if (!item) {
      throw new NotFoundException('Wishlist item not found');
    }
    return item;
  }

  @logBookOperation
  async updateWishlistItem(
    wishlistId: number,
    wishlistItemId: number,
    destinationWishlistId: number,
    userId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    await Promise.all([
      this.getOwnedWishlist(client, wishlistId, userId),
      this.getOwnedWishlist(client, destinationWishlistId, userId),
    ]);

    const { data: item, error: itemError } = await client
      .from('wishlist_book')
      .select('*')
      .eq('id', wishlistItemId)
      .eq('wishlist_id', wishlistId)
      .maybeSingle();

    if (itemError) {
      this.throwDatabaseError(itemError, 'Failed to retrieve wishlist book');
    }
    if (!item) {
      throw new NotFoundException('Wishlist item not found');
    }
    if (wishlistId === destinationWishlistId) {
      return item;
    }

    const { data: existingItem, error: existingError } = await client
      .from('wishlist_book')
      .select('id')
      .eq('wishlist_id', destinationWishlistId)
      .eq('book_id', item.book_id)
      .maybeSingle();

    if (existingError) {
      this.throwDatabaseError(existingError, 'Failed to check destination wishlist');
    }
    if (existingItem) {
      throw new ConflictException('Book is already in the destination wishlist');
    }

    const { data: updatedItem, error } = await client
      .from('wishlist_book')
      .update({ wishlist_id: destinationWishlistId })
      .eq('id', wishlistItemId)
      .eq('wishlist_id', wishlistId)
      .select()
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to move wishlist book');
    }
    if (!updatedItem) {
      throw new NotFoundException('Wishlist item not found');
    }
    return updatedItem;
  }

  @logBookOperation
  async libraryCollection(
    libraryId: number,
    userId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    const { data: library, error: libraryError } = await client
      .from('library')
      .select('id, user_id')
      .eq('id', libraryId)
      .maybeSingle();

    if (libraryError) {
      this.throwDatabaseError(libraryError, 'Failed to retrieve library');
    }
    if (!library) {
      throw new NotFoundException('Library not found');
    }

    let ownerId = library.user_id;
    if (ownerId !== userId) {
      const { data: access, error: accessError } = await client
        .from('library_access')
        .select('id')
        .eq('library_id', libraryId)
        .eq('user_id', userId)
        .eq('status', 'approved')
        .maybeSingle();

      if (accessError) {
        this.throwDatabaseError(accessError, 'Failed to check library access');
      }
      if (!access) {
        throw new ForbiddenException('You do not have access to this library');
      }
    }

    const { data: books, error } = await client
      .from('book')
      .select('*')
      .eq('library_id', libraryId)
      .eq('owner_id', ownerId);

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve library books');
    }
    return books ?? [];
  }

  @logBookOperation
  async getById(bookId: number, accessToken: string) {
    return this.getBook(this.client(accessToken), bookId);
  }

  @logBookOperation
  async create(bookData: BookCreateData, accessToken: string): Promise<BookRow> {
    const client = this.client(accessToken);
    const { data: library, error: libraryError } = await client
      .from('library')
      .select('id, user_id')
      .eq('id', bookData.library_id)
      .maybeSingle();

    if (libraryError) {
      this.throwDatabaseError(libraryError, 'Failed to retrieve library');
    }
    if (!library) {
      throw new NotFoundException('Library not found');
    }
    if (library.user_id !== bookData.owner_id) {
      throw new ForbiddenException('Only the library owner can add a book');
    }

    const { data: book, error } = await client
      .from('book')
      .insert({
        title: bookData.title,
        author: bookData.author,
        isbn: bookData.isbn?.trim() || null,
        thumbnail: bookData.thumbnail ?? null,
        description: bookData.description ?? null,
        library_id: bookData.library_id,
        owner_id: bookData.owner_id,
        status: bookData.status ?? 'active',
        is_private: bookData.is_private ?? false,
        borrower_id: bookData.borrower_id ?? null,
        borrowed_at:
          this.timestamp(bookData.borrowed_at) ?? new Date().toISOString(),
        return_by_date: this.timestamp(bookData.return_by_date),
      })
      .select()
      .single();

    if (error) {
      this.throwDatabaseError(error, 'Failed to create book');
    }
    return book;
  }

  @logBookOperation
  async createBatch(
    userId: string,
    libraryId: number,
    bookInputList: CreateBookInputDto[],
    accessToken: string,
  ) {
    const failures: {
      bookTitle?: string;
      error: string;
      data: CreateBookInputDto;
    }[] = [];
    const inserted: BookRow[] = [];

    for (const bookInput of bookInputList) {
      try {
        const book = await this.create(
          {
            ...bookInput,
            library_id: libraryId,
            owner_id: userId,
            status: bookInput.status || 'active',
            borrower_id: null,
            return_by_date: bookInput.return_by_date || null,
            borrowed_at: new Date(),
          },
          accessToken,
        );
        inserted.push(book);
      } catch (error) {
        failures.push({
          bookTitle: bookInput.title,
          error: error instanceof Error ? error.message : 'Unknown database error',
          data: bookInput,
        });
      }
    }

    return {
      message: `Batch process completed. ${failures.length} failure(s) occurred.`,
      summary: {
        totalProcessed: bookInputList.length,
        successCount: inserted.length,
        failureCount: failures.length,
      },
      failures,
      inserted,
    };
  }

  @logBookOperation
  async updateBook(
    bookId: number,
    updateData: BookUpdateData,
    userId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    const book = await this.getBook(client, bookId);
    if (book.owner_id !== userId) {
      throw new ForbiddenException('Only the book owner can update this book');
    }

    const updates: BookUpdateData = {};
    if (updateData.title !== undefined) updates.title = updateData.title;
    if (updateData.author !== undefined) updates.author = updateData.author;
    if (updateData.isbn !== undefined) updates.isbn = updateData.isbn;
    if (updateData.thumbnail !== undefined) {
      updates.thumbnail = updateData.thumbnail;
    }
    if (updateData.description !== undefined) {
      updates.description = updateData.description;
    }
    if (updateData.status !== undefined) updates.status = updateData.status;
    if (updateData.borrower_id !== undefined) {
      updates.borrower_id = updateData.borrower_id;
    }
    if (updateData.is_private !== undefined) {
      updates.is_private = updateData.is_private;
    }
    if (updateData.borrowed_at !== undefined) {
      updates.borrowed_at = this.timestamp(updateData.borrowed_at);
    }
    if (updateData.return_by_date !== undefined) {
      updates.return_by_date = this.timestamp(updateData.return_by_date);
    }

    if (Object.keys(updates).length === 0) {
      throw new BadRequestException('No valid book fields provided for update');
    }

    const { data: updatedBook, error } = await client
      .from('book')
      .update(updates)
      .eq('id', bookId)
      .eq('owner_id', userId)
      .select()
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to update book');
    }
    if (!updatedBook) {
      throw new NotFoundException('Book not found');
    }
    return updatedBook;
  }

  @logBookOperation
  async requestBorrow(
    bookId: number,
    borrowerId: string,
    returnByDate: string | Date,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    const book = await this.getBook(client, bookId);
    if (book.is_private) {
      throw new BadRequestException('Book is not available for borrowing');
    }
    if (book.owner_id === borrowerId) {
      throw new BadRequestException('You cannot request to borrow your own book');
    }
    if (book.library_id === null) {
      throw new BadRequestException(
        'This book is not associated with a library',
      );
    }

    const { data: existingRequest, error: existingError } = await client
      .from('book_access')
      .select('id')
      .eq('book_id', bookId)
      .eq('borrower_id', borrowerId)
      .eq('status', 'pending')
      .maybeSingle();

    if (existingError) {
      this.throwDatabaseError(existingError, 'Failed to check borrow request');
    }
    if (existingRequest) {
      throw new ConflictException(
        'You have already requested to borrow this book',
      );
    }

    const { data: request, error } = await client
      .from('book_access')
      .insert({
        book_id: bookId,
        borrower_id: borrowerId,
        owner_id: book.owner_id,
        library_id: book.library_id,
        return_by_date: this.timestamp(returnByDate),
        status: 'pending',
      })
      .select()
      .single();

    if (error) {
      this.throwDatabaseError(error, 'Failed to create borrow request');
    }
    return request;
  }

  @logBookOperation
  async respondToBorrow(
    requestId: number,
    response: 'approved' | 'rejected',
    ownerId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    const { data: request, error: requestError } = await client
      .from('book_access')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (requestError) {
      this.throwDatabaseError(requestError, 'Failed to retrieve borrow request');
    }
    if (!request) {
      throw new NotFoundException('Borrow request not found');
    }
    if (request.owner_id !== ownerId) {
      throw new ForbiddenException('Only the book owner can respond to requests');
    }


    const { data: updatedRequest, error } = await client
      .from('book_access')
      .update({
        status: response,
        approved_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .eq('owner_id', ownerId)
      .select()
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to respond to borrow request');
    }
    if (!updatedRequest) {
      throw new NotFoundException('Borrow request not found');
    }
    return updatedRequest;
  }

  @logBookOperation
  async getBorrowRequests(ownerId: string, accessToken: string) {
    const client = this.client(accessToken);
    const { data: requests, error } = await client
      .from('book_access')
      .select('*')
      .eq('owner_id', ownerId);

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve borrow requests');
    }
    if (!requests?.length) {
      return [];
    }

    const bookIds = [...new Set(requests.map(({ book_id }) => book_id))];
    const { data: books, error: booksError } = await client
      .from('book')
      .select('*')
      .in('id', bookIds);

    if (booksError) {
      this.throwDatabaseError(booksError, 'Failed to retrieve requested books');
    }
    const booksById = new Map<number, BookRow>();
    for (const book of books ?? []) {
      booksById.set(book.id, book);
    }

    return requests.map((request) => ({
      ...request,
      library_book: booksById.get(request.book_id) ?? null,
    }));
  }

  @logBookOperation
  async getLibraryBorrowRequests(
    bookId: number,
    accessToken: string,
  ) {
    const client = this.client(accessToken);

    const { data: requests, error } = await client
      .from('book_access')
      .select('*')
      .eq('book_id', bookId);

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve borrow requests');
    }

    const borrowerIds = [
      ...new Set((requests ?? []).map(({ borrower_id }) => borrower_id)),
    ];

    const { data: profiles, error: profilesError } = borrowerIds.length
      ? await client
          .from('profiles')
          .select('id, name:display_name')
          .in('id', borrowerIds)
      : { data: [], error: null };

    if (profilesError) {
      this.throwDatabaseError(profilesError, 'Failed to retrieve borrowers');
    }
    const profilesById = new Map<string, any>();
    for (const profile of profiles ?? []) {
      profilesById.set(profile.id, profile);
    }

    return (requests ?? []).map((request) => ({
      ...request,
      name: profilesById.get(request.borrower_id)?.name ?? null,
    }));
  }

  @logBookOperation
  async updateThumbnail(
    bookId: number,
    thumbnail: string,
    ownerId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);
    await this.getBook(client, bookId);
    const { data: book, error } = await client
      .from('book')
      .update({ thumbnail })
      .eq('id', bookId)
      .eq('owner_id', ownerId)
      .select()
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to update book thumbnail');
    }
    if (!book) {
      throw new ForbiddenException('Only the book owner can update this thumbnail');
    }
    return book;
  }

  @logBookOperation
  async borrowedBooks(
    borrowerId: string,
    userId: string,
    accessToken: string,
  ) {
    if (borrowerId !== userId) {
      throw new ForbiddenException('You can only view your borrowed books');
    }

    const { data: books, error } = await this.client(accessToken)
      .from('book')
      .select('*')
      .eq('borrower_id', borrowerId);

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve borrowed books');
    }
    return books ?? [];
  }

  @logBookOperation
  async createBookHandover(
    handoverDetails: {
      library_book_id: number;
      meeting_date: string | Date;
      borrower_id: string;
      meeting_time: string;
      lastEditorId: string;
      handover_status: HandoverStatus;
      meeting_location: string;
      borrower_phone_number: string;
      lender_phone_number: string;
      handover_confirmed: boolean;
      book_handover_type: HandoverType;
      handover_pin?: number;
    },
    userId: string,
    accessToken: string,
  ) {
    if (
      handoverDetails.book_handover_type !== 'return' &&
      handoverDetails.book_handover_type !== 'borrow'
    ) {
      throw new BadRequestException(
        "book_handover_type is required and must be 'return' or 'borrow'",
      );
    }

    const client = this.client(accessToken);
    const book = await this.getBook(client, handoverDetails.library_book_id);

    if (
      book.owner_id !== userId &&
      book.borrower_id !== userId &&
      handoverDetails.borrower_id !== userId
    ) {
      throw new ForbiddenException('You cannot create this book handover');
    }
    if (handoverDetails.lastEditorId !== userId) {
      throw new ForbiddenException('Invalid handover editor');
    }

    const handoverData = {
      borrower_id: handoverDetails.borrower_id,
      lender_id: book.owner_id,
      meeting_time: handoverDetails.meeting_time,
      meeting_date:
        handoverDetails.meeting_date instanceof Date
          ? handoverDetails.meeting_date.toISOString().slice(0, 10)
          : handoverDetails.meeting_date,
      handover_confirmed: handoverDetails.handover_confirmed,
      meeting_location: handoverDetails.meeting_location,
      borrower_phone_number: handoverDetails.borrower_phone_number,
      lender_phone_number: handoverDetails.lender_phone_number,
      last_editor_id: userId,
      handover_status: handoverDetails.handover_status,
      handover_pin: handoverDetails.handover_pin,
      book_handover_type: handoverDetails.book_handover_type,
    };
/*
* TODO:
* confirm that this logic does not over write each time you add a new handover, because we want to record each round trip.
*/
    const { data: existingHandover, error: existingError } = await client
      .from('book_handovers')
      .select('*')
      .eq('book_id', book.id)
      .eq('borrower_id', handoverDetails.borrower_id)
      .eq('lender_id', book.owner_id)
      .eq('book_handover_type', handoverDetails.book_handover_type)
      .maybeSingle();

    if (existingError) {
      this.throwDatabaseError(existingError, 'Failed to check book handover');
    }

    const handoverResult = existingHandover
      ? await client
          .from('book_handovers')
          .update({...handoverData})
          .eq('id', existingHandover.id)
          .select()
          .single()
      : await client
          .from('book_handovers')
          .insert({
            ...handoverData,
            book_id: book.id,
          })
          .select()
          .single();

    if (handoverResult.error) {
      this.throwDatabaseError(
        handoverResult?.error,
        'Failed to save book handover',
      );
    }
    const handover = handoverResult.data;
    return { ...handover, library_book_id: handover.book_id };
  }

  @logBookOperation
  async confirmBookHandover(
    bookHandoverId: number,
    handoverPin: number,
    userId: string,
    accessToken: string,
  ) {
    const client = this.client(accessToken);

    const { data: handover, error: handoverError } = await client
      .from('book_handovers')
      .select('*')
      .eq('id', bookHandoverId)
      .maybeSingle();

    if (handoverError) {
      this.throwDatabaseError(handoverError, 'Failed to retrieve book handover');
    }
    if (!handover) {
      throw new NotFoundException('Book handover not found');
    }
    if (handover.lender_id !== userId) {
      throw new ForbiddenException('Only the book owner can confirm this handover');
    }
    if (handover.handover_pin === null || Number(handoverPin) !== handover.handover_pin) {
      throw new BadRequestException('Invalid handover PIN');
    }

    const { data: confirmedHandover, error: confirmError } = await client
      .from('book_handovers')
      .update({
        handover_confirmed: true,
        handover_status: 'approved',
        last_editor_id: userId,
      })
      .eq('id', bookHandoverId)
      .select()
      .single();

    if (confirmError) {
      this.throwDatabaseError(confirmError, 'Failed to confirm book handover');
    }

    if (handover.book_handover_type === 'borrow') {
      const { error: bookError } = await client
        .from('book')
        .update({
          borrower_id: handover.borrower_id,
          status: 'borrowed',
        })
        .eq('id', handover.book_id)
        .eq('owner_id', userId);

      if (bookError) {
        this.throwDatabaseError(bookError, 'Failed to update book after handover');
      }
    }

    return {
      ...confirmedHandover,
      library_book_id: confirmedHandover.book_id,
    };
  }

  @logBookOperation
  async getBookHandoverByBookId(
    bookId: number, userId: string, accessToken: string,
  ) {
    const client = this.client(accessToken);
    const { data: handover, error } = await client
      .from('book_handovers')
      .select('*')
      .eq('book_id', bookId)
      .or(`lender_id.eq.${userId}, borrower_id.eq.${userId}, book_id.eq.${bookId}`)
      .limit(1)
      .maybeSingle();

    if (error) {
      this.throwDatabaseError(error, 'Failed to retrieve book handover');
    }
    return handover ? { ...handover, library_book_id: handover.book_id } : [];
  }
}
