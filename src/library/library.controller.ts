import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Put,
  Delete,
  UseGuards,
  Query,
  BadRequestException,
  ForbiddenException,
  UploadedFile,
  UseInterceptors,
  Req,
  UnauthorizedException,
  ParseIntPipe,
} from '@nestjs/common';
import type { Request } from 'express';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { LibraryService } from './library.service';
import type { LibraryUpdateInput } from './library.service';
import { Library } from '../models/library.model';
import { SupabaseAuthGuard } from 'src/auth/supabase-auth.guard';
import { FileInterceptor } from '@nestjs/platform-express';
import { ImageFactory } from 'src/cloudinary/image.factory';
import { BookBatchRequestDto } from 'src/dto/CreateBookInputDto';

type SupabaseAuthenticatedRequest = Request & { user: SupabaseUser };

@Controller('library')
export class LibraryController {
  constructor(
    private readonly libraryService: LibraryService,
    private readonly imageFactory: ImageFactory
  ) { }

  @UseGuards(SupabaseAuthGuard)
  @Post('create')
  create(
    @Body() library: Partial<Library>,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    return this.libraryService.create(
      library,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get('all')
  findAllLibraries(@Req() req: SupabaseAuthenticatedRequest) {
    return this.libraryService.findAll(this.getAccessToken(req));
  }

  @UseGuards(SupabaseAuthGuard)
  @Get()
  findAll(
    @Query('name') name: string,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    if (!name) {
      throw new BadRequestException('Query parameter "name" is required.');
    }
    return this.libraryService.getLibraryByName(
      name,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get(':id')
  findOne(
    @Param('id') userId: string,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    if (userId !== req.user.id) {
      throw new ForbiddenException('You can only retrieve your own library');
    }

    return this.libraryService.getLibrary(
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get('user-requests/:userId')
  getUserLibrariesRequests(
    @Param('userId') userId: string,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    if (userId !== req.user.id) {
      throw new ForbiddenException(
        'You can only view your own library access requests',
      );
    }

    return this.libraryService.getUserLibraryRequests(
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get('library-requests/:libraryId')
  getLibraryRequests(
    @Param('libraryId', ParseIntPipe) libraryId: number,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    return this.libraryService.getLibrariesRequests(
      libraryId,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Put(':id/edit')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateLibrary: LibraryUpdateInput,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    return this.libraryService.update(
      id,
      req.user.id,
      this.getAccessToken(req),
      updateLibrary,
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Delete(':id')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    return this.libraryService.remove(
      id,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':libraryId/:userId/request')
  requestAccess(
    @Param('userId') userId: string,
    @Param('libraryId', ParseIntPipe) libraryId: number,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    if (userId !== req.user.id) {
      throw new ForbiddenException(
        'The request user ID must match the authenticated user',
      );
    }

    return this.libraryService.requestAccess(
      req.user.id,
      libraryId,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':requestId/response')
  async approveAccess(
    @Param('requestId', ParseIntPipe) requestId: number,
    @Body('response') response: string,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    return this.libraryService.approveAccess(
      requestId,
      response,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':libraryId/thumbnail')
  @UseInterceptors(FileInterceptor('thumbnail'))
  async updateThumbnail(
    @Param('libraryId', ParseIntPipe) libraryId: number,
    @UploadedFile() thumbnail: Express.Multer.File,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    if (!thumbnail) {
      throw new BadRequestException('Thumbnail URL is required');
    }
    if (libraryId === null || libraryId === undefined) {
      throw new BadRequestException('User ID is required');
    }

    // Save image to Cloudinary
    const publicUrl = await this.imageFactory.saveImage(
      'library_thumbnail',
      thumbnail,
    );

    // Update the library's thumbnail URL in the database
    return this.libraryService.updateLibraryThumbnail(
      libraryId,
      publicUrl,
      req.user.id,
      this.getAccessToken(req),
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':libraryId/batch-create')
  async batchCreateBooks(
    @Req() req: SupabaseAuthenticatedRequest,
    @Param('libraryId') libraryId: number,
    @Body() requestData: BookBatchRequestDto,
  ) {
    const userId: string = req.user.id;
    const incomingBookList = requestData['booklist'];
    return this.libraryService.processBookBatchWithReport(
      userId,
      libraryId,
      incomingBookList,
      this.getAccessToken(req),
    );
  }

  private getAccessToken(req: SupabaseAuthenticatedRequest): string {
    const authorization = req.headers.authorization;
    if (
      typeof authorization !== 'string' ||
      !authorization.startsWith('Bearer ')
    ) {
      throw new UnauthorizedException('Missing Bearer token');
    }
    return authorization.slice(7).trim();
  }
}
