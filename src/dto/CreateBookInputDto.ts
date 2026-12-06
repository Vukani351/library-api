import { Type } from 'class-transformer';
import {
  Allow,
  ValidateNested,
  IsArray,
  ArrayNotEmpty,
  IsString,
  IsNotEmpty,
  IsInt,
  IsOptional,
  IsDateString,
  IsBoolean,
} from 'class-validator';

export class CreateBookInputDto {
  @IsString()
  @IsNotEmpty({ message: 'Title is required for creation.' })
  title!: string;

  @IsString()
  @IsNotEmpty({ message: 'Author is required.' })
  author!: string;

  // owner_id and library_id are set by the controller from request context.
  @Allow()
  owner_id?: string | number;

  @IsInt()
  @IsOptional()
  library_id?: number;

  @IsString()
  @IsOptional()
  status?: string;

  // Optional inputs (allowed to be missing)
  @IsString()
  @IsOptional()
  thumbnail?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  isbn?: string;

  @IsDateString()
  @IsOptional()
  return_by_date?: string;

  @IsBoolean()
  @IsOptional()
  is_private?: boolean;
}

// 2. DTO representing the *entire* request wrapper.
export class BookBatchRequestDto {
  @IsArray()
  @ArrayNotEmpty({ message: 'The book list must not be empty.' })
  @ValidateNested({ each: true }) // Crucial: Tells validator to check *every* item in the array
  @Type(() => CreateBookInputDto) // Crucial: Tells class-transformer how to convert the plain objects
  'booklist': CreateBookInputDto[]; // Exact property name expected in JSON body
}