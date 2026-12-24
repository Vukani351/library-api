/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Body,
  Param,
  Put,
  Delete,
  UseGuards,
  Req,
  NotFoundException,
  ForbiddenException,
  UploadedFile,
  UseInterceptors,
  ParseIntPipe,
  UnauthorizedException,
} from '@nestjs/common';
import { BookService } from './book.service';
import { SupabaseAuthGuard } from 'src/auth/supabase-auth.guard';
import { ImageFactory } from 'src/cloudinary/image.factory';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CreateWishlistBookDto,
  CreateWishlistDto,
} from 'src/dto/CreateWishlistDto';
import { UpdateWishlistDto } from 'src/dto/UpdateWishlistDto';
import { CreateBookInputDto } from 'src/dto/CreateBookInputDto';
import { AuthenticatedRequest, BookUpdateData } from 'src/database/supabase.types';


@Controller('book')
export class BookController {
  constructor(
    private readonly bookService: BookService,
    private readonly imageFactory: ImageFactory,
  ) {}

  @UseGuards(SupabaseAuthGuard)
  @Get('library/:libraryId')
  async getAllLibraryBooks(
    @Param('libraryId', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.libraryCollection(
      id,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get(':libraryBookId')
  async findOne(
    @Param('libraryBookId', ParseIntPipe) libraryBookId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.getById(
      libraryBookId,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post('/new')
  async create(
    @Body() bookData: CreateBookInputDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (!userId) {
      throw new NotFoundException('User not authenticated');
    }
    const libraryId = bookData.library_id;
    if (typeof libraryId !== 'number' || !Number.isInteger(libraryId)) {
      throw new BadRequestException('A valid library_id is required');
    }
    return await this.bookService.create({
      thumbnail: bookData.thumbnail,
      description: bookData.description,
      library_id: libraryId,
      title: bookData.title,
      author: bookData.author,
      isbn: bookData['isbn'] || null,
      owner_id: userId,
      status: 'active',
      is_private: bookData.is_private ?? false,
    }, this.getAccessToken(req));
  }

  @UseGuards(SupabaseAuthGuard)
  @Put('update/:libraryBookId')
  async update(
    @Param('libraryBookId', ParseIntPipe) libraryBookId: number,
    @Body() updateData: BookUpdateData,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.updateBook(
      libraryBookId,
      updateData,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':libraryBookId/request-borrow')
  async requestBorrow(
    @Param('libraryBookId', ParseIntPipe) libraryBookId: number,
    @Body('returnByDate') returnByDate: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.requestBorrow(
      libraryBookId,
      req.user.id,
      returnByDate,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post('borrow/:requestId/approve')
  async approveBorrow(
    @Param('requestId', ParseIntPipe) requestId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.respondToBorrow(
      requestId,
      'approved',
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post('borrow/:requestId/reject')
  async rejectBorrow(
    @Param('requestId', ParseIntPipe) requestId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.respondToBorrow(
      requestId,
      'rejected',
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get('borrow-requests/:ownerId')
  async getBorrowRequests(
    @Param('ownerId') ownerId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (ownerId !== req.user.id) {
      throw new ForbiddenException('You can only view your own borrow requests');
    }
    return this.bookService.getBorrowRequests(
      ownerId,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get('requests/:libraryBookId')
  async getLibraryBorrowRequests(
    @Param('libraryBookId', ParseIntPipe) libraryBookId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.getLibraryBorrowRequests(
      libraryBookId,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @UseInterceptors(FileInterceptor('thumbnail'))
  @Post(':libraryBookId/thumbnail')
  async updateThumbnail(
    @Param('libraryBookId', ParseIntPipe) libraryBookId: number,
    @UploadedFile() thumbnail: Express.Multer.File,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!thumbnail) {
      throw new NotFoundException('Thumbnail is required');
    }

    // Verify the selected library copy before uploading its thumbnail.
    const copy = await this.bookService.getById(
      libraryBookId,
      this.getAccessToken(req),
    );
    if (copy.owner_id !== req.user.id) {
      throw new ForbiddenException('Only the book owner can update this thumbnail');
    }

    const publicUrl = await this.imageFactory.saveImage(
      'book_thumbnail',
      thumbnail,
    );

    // Save the Cloudinary URL on the Supabase book row.
    return this.bookService.updateThumbnail(
      copy.id,
      publicUrl,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':libraryBookId/handover')
  async createBookHandover(
    @Param('libraryBookId', ParseIntPipe) libraryBookId: number,
    @Body('meeting_location') meetingLocation: string,
    @Body('borrower_id') borrowerId: string,
    @Body('meeting_date') meetingDate: string,
    @Body('meeting_time') meetingTime: string,
    @Body('borrower_phone_number') borrowerPhoneNumber: string,
    @Body('lender_phone_number') lenderPhoneNumber: string,
    @Body('handover_status')
    handoverStatus: 'pending' | 'approved' | 'rejected',
    @Body('handover_confirmed') handoverConfirmed: boolean,
    @Body('book_handover_type') bookHandoverType: 'return' | 'borrow',
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.createBookHandover(
      {
        library_book_id: libraryBookId,
        borrower_id: borrowerId,
        borrower_phone_number: borrowerPhoneNumber,
        lastEditorId: req.user.id,
        lender_phone_number: lenderPhoneNumber,
        meeting_date: meetingDate,
        meeting_time: meetingTime,
        meeting_location: meetingLocation,
        handover_status: handoverStatus,
        handover_confirmed: handoverConfirmed,
        book_handover_type: bookHandoverType,
        handover_pin: Math.floor(100000 + Math.random() * 2000)
      },
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post('handover/confirm')
  async confirmBookHandover(
    @Body('book_handovers_id') bookHandoversId: number,
    @Body('handover_pin') handoverPin: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.confirmBookHandover(
      Number(bookHandoversId),
      handoverPin,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get(':libraryBookId/handover')
  async getBookHandover(
    @Param('libraryBookId', ParseIntPipe) libraryBookId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.getBookHandoverByBookId(
      libraryBookId,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get(':borrowerId/borrowed')
  async find(
    @Param('borrowerId') borrowerId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.bookService.borrowedBooks(
      borrowerId,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post('wishlist')
  createWishlist(
    @Body() wishlist: CreateWishlistDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.createWishlist(
      userId,
      wishlist,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post('wishlist/:wishlistId/new')
  createWishlistBook(
    @Param('wishlistId', ParseIntPipe) wishlistId: number,
    @Body() wishlistBook: CreateWishlistBookDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.createWishlistBook(
      wishlistId,
      userId,
      wishlistBook,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get('wishlist/user')
  getWishlists(@Req() req: AuthenticatedRequest) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.getWishlists(userId, this.getAccessToken(req));
  }

  @UseGuards(SupabaseAuthGuard)
  @Get('wishlist/:wishlistId')
  getWishlist(
    @Param('wishlistId', ParseIntPipe) wishlistId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.getWishlist(
      wishlistId,
      userId,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Put('wishlist/:wishlistId')
  updateWishlist(
    @Param('wishlistId', ParseIntPipe) wishlistId: number,
    @Body() updateData: UpdateWishlistDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.updateWishlist(
      wishlistId,
      userId,
      updateData,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Delete('wishlist/:wishlistId')
  deactivateWishlist(
    @Param('wishlistId', ParseIntPipe) wishlistId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.deactivateWishlist(
      wishlistId,
      userId,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Delete('wishlist/:wishlistId/book/:wishlistItemId')
  deleteWishlistItem(
    @Param('wishlistId', ParseIntPipe) wishlistId: number,
    @Param('wishlistItemId', ParseIntPipe) wishlistItemId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.deleteWishlistItem(
      wishlistId,
      wishlistItemId,
      userId,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Put('wishlist/:wishlistId/book/:wishlistItemId')
  updateWishlistItem(
    @Param('wishlistId', ParseIntPipe) wishlistId: number,
    @Param('wishlistItemId', ParseIntPipe) wishlistItemId: number,
    @Body('wishlist_id', ParseIntPipe) destinationWishlistId: number,
    @Req() req: AuthenticatedRequest,
  ) {
    const userId = req.user?.id;
    if (typeof userId !== 'string') {
      throw new UnauthorizedException('User not authenticated');
    }

    return this.bookService.updateWishlistItem(
      wishlistId,
      wishlistItemId,
      destinationWishlistId,
      userId,
      this.getAccessToken(req),
    );
  }

  private getAccessToken(req: AuthenticatedRequest): string {
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer token');
    }
    return authorization.slice(7).trim();
  }
}
