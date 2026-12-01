import {
  BadRequestException,
  Controller,
  Param,
  ParseIntPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Body,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AuthGuard } from '../auth/auth.guard';
import { CreateBookNoteDto } from '../dto/CreateBookNoteDto';
import { NoteService } from './note.service';

@Controller('notes')
export class NoteController {
  constructor(private readonly noteService: NoteService) {}

  @UseGuards(AuthGuard)
  @Post('book/:bookId')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  uploadBookNote(
    @Param('bookId', ParseIntPipe) bookId: number,
    @Body() note: CreateBookNoteDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Note file is required');
    }

    return this.noteService.uploadBookNote(bookId, note, file);
  }
}
