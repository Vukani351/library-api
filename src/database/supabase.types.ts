
import type { Request } from 'express';
import type { User as SupabaseUser } from '@supabase/supabase-js';

type Table<Row, Insert extends Partial<Row> = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Partial<Row>;
  Relationships: [];
};

export type BookRow = {
  id: number;
  title: string;
  author: string;
  isbn: string | null;
  thumbnail: string | null;
  description: string | null;
  owner_id: string;
  library_id: number | null;
  borrower_id: string | null;
  is_private: boolean;
  borrowed_at: string | null;
  return_by_date: string | null;
  status: string;
  createdat: string;
  updatedat: string;
};

export type WishlistRow = {
  id: number;
  user_id: string;
  name: string;
  description: string | null;
  accessibility: boolean;
  status: string;
  createdat: string;
  updatedat: string;
};

export type WishlistBookRow = {
  id: number;
  wishlist_id: number;
  book_id: number;
  category: string | null;
  createdat: string;
};

export interface Database {
  public: {
    Tables: {
      book: Table<
        BookRow,
        Partial<BookRow> & Pick<BookRow, 'title' | 'author' | 'owner_id' | 'status'>
      >;
      book_access: Table<
        {
          id: number;
          book_id: number;
          borrower_id: string;
          owner_id: string;
          library_id: number;
          status: 'pending' | 'approved' | 'rejected';
          requested_at: string;
          approved_at: string | null;
          return_by_date: string | null;
          createdat: string;
          updatedat: string;
        }
      >;
      book_handovers: Table<
        {
          id: number;
          book_id: number;
          lender_id: string;
          borrower_id: string;
          meeting_location: string | null;
          meeting_date: string | null;
          meeting_time: string | null;
          handover_status: 'pending' | 'approved' | 'rejected';
          book_handover_type: 'return' | 'borrow';
          handover_confirmed: boolean;
          borrower_phone_number: string | null;
          last_editor_id: string | null;
          lender_phone_number: string | null;
          handover_pin: number | null;
          createdat: string;
          updatedat: string;
        }
      >;
      library: Table<
        {
          id: number;
          name: string;
          description: string | null;
          user_id: string;
          thumbnail: string | null;
          address: string | null;
          is_private: number;
          status: string;
          createdat: string;
          updatedat: string;
        }
      >;
      library_access: Table<
        {
          id: number;
          library_id: number;
          user_id: string;
          owner_id: string;
          status: 'pending' | 'approved' | 'rejected';
          requested_at: string;
          approved_at: string | null;
          createdat: string;
          updatedat: string;
        }
      >;
      profiles: Table<
        {
          id: string;
          display_name: string | null;
          phone: string | null;
          status: string;
          address: string | null;
          avatar_url: string | null;
          createdat: string;
          updatedat: string;
        }
      >;
      wishlist: Table<
        WishlistRow,
        Partial<WishlistRow> & Pick<WishlistRow, 'user_id' | 'name'>
      >;
      wishlist_book: Table<
        WishlistBookRow,
        Partial<WishlistBookRow> & Pick<WishlistBookRow, 'wishlist_id' | 'book_id'>
      >;
    };
    Views: { [_ in never]: never };
    Functions: { [_ in never]: never };
    Enums: {
      access_status_enum: 'pending' | 'approved' | 'rejected';
      // handover_type_enum: 'return' | 'borrow';
    };
    CompositeTypes: { [_ in never]: never };
  };
}

export type HandoverStatus = 'pending' | 'approved' | 'rejected';
export type HandoverType = 'return' | 'borrow';
export type WishlistBookWithBook = WishlistBookRow & { book: BookRow };
export type WishlistWithBooks = WishlistRow & {
  wishlist_books: WishlistBookWithBook[];
};
export type BookCreateData = {
  title: string;
  author: string;
  isbn?: string | null;
  thumbnail?: string | null;
  description?: string | null;
  library_id: number;
  owner_id: string;
  status?: string;
  is_private?: boolean;
  borrower_id?: string | null;
  borrowed_at?: string | Date | null;
  return_by_date?: string | Date | null;
};
export type BookUpdateData = Partial<
  Pick<
    BookRow,
    | 'title'
    | 'author'
    | 'isbn'
    | 'thumbnail'
    | 'description'
    | 'status'
    | 'borrower_id'
    | 'is_private'
    | 'borrowed_at'
    | 'return_by_date'
  >
>;

export type AuthenticatedRequest = Request & { user: SupabaseUser };