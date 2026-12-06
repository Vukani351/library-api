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
import { AuthGuard } from 'src/auth/auth.guard';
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

  @Post('create')
  create(@Body() library: Partial<Library>) {
    return this.libraryService.create(library);
  }

  // @UseGuards(AuthGuard)
  @Get("all")
  findAllLibraries() {
    return this.libraryService.findAll();
  }

  @UseGuards(AuthGuard)
  @Get()
  findAll(@Query('name') name: string) {
    if (!name) {
      throw new Error('Query parameter "name" is required.');
    }
    return this.libraryService.getLibraryByName(name);
  }

  @UseGuards(SupabaseAuthGuard)
  @Get(':id')
  findOne(
    @Param('id') userId: string,
    @Req() req: SupabaseAuthenticatedRequest,
  ) {
    return this.libraryService.getLibrary(userId, this.getAccessToken(req));
  }

  @UseGuards(AuthGuard)
  @Get('user-requests/:userId')
  getUserLibrariesRequests(@Param('userId') userId: number) {
    return this.libraryService.getUserLibraryRequests(userId);
  }

  @UseGuards(AuthGuard)
  @Get('library-requests/:libraryId')
  getLibraryRequests(@Param('libraryId') libraryId: string): any {
    return this.libraryService.getLibrariesRequests(+libraryId);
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

  @UseGuards(AuthGuard)
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.libraryService.remove(+id);
  }

  @UseGuards(AuthGuard)
  @Post(':libraryId/:userId/request')
  requestAccess(
    @Param('userId') userId: number,
    @Param('libraryId') libraryId: number,
  ) {
    return this.libraryService.requestAccess(userId, libraryId);
  }

  @UseGuards(AuthGuard)
  @Post(':requestId/response')
  async approveAccess(
    @Param('requestId') requestId: number,
    @Body('response') response: string) {
    return this.libraryService.approveAccess(requestId, response);
  }

  @Post(':libraryId/thumbnail')
  @UseInterceptors(FileInterceptor('thumbnail'))
  async updateThumbnail(
    @Param('libraryId') libraryId: number,
    @UploadedFile() thumbnail: Express.Multer.File,
  ): Promise<Library> {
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
    const updatedLibrary = await this.libraryService.updateLibraryThumbnail(libraryId, publicUrl);
    if (!updatedLibrary) {
      throw new BadRequestException('Failed to update library thumbnail.');
    }
    return updatedLibrary;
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
