-- ============================================================================
-- 1. ENUM TYPES
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'access_status_enum') THEN
    CREATE TYPE access_status_enum AS ENUM ('pending', 'approved', 'rejected');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'handover_type_enum') THEN
    CREATE TYPE handover_type_enum AS ENUM ('return', 'borrow');
  END IF;
END
$$;

-- ============================================================================
-- 2. AUTO-UPDATE TIMESTAMP HELPER FUNCTION
-- ============================================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updatedat = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 3. PROFILE TABLE (UUID primary key linked to auth.users)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profile (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name VARCHAR(150),
  email VARCHAR(255) UNIQUE,
  status VARCHAR(50) NOT NULL DEFAULT 'active',
  address VARCHAR(255),
  thumbnail TEXT,
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updatedat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.sync_profile_from_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profile (id, name, email)
  VALUES (NEW.id, NEW.raw_user_meta_data ->> 'name', NEW.email)
  ON CONFLICT (id) DO UPDATE
  SET
    name = COALESCE(EXCLUDED.name, public.profile.name),
    email = EXCLUDED.email;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_from_auth_user ON auth.users;
CREATE TRIGGER trg_sync_profile_from_auth_user
AFTER INSERT OR UPDATE OF email, raw_user_meta_data ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.sync_profile_from_auth_user();

DROP TRIGGER IF EXISTS trg_profile_updated_at ON public.profile;
CREATE TRIGGER trg_profile_updated_at
BEFORE UPDATE ON public.profile
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 4. LIBRARY TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.library (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  user_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  thumbnail TEXT,
  address VARCHAR(255),
  is_private INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(100) NOT NULL,
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updatedat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_library_updated_at ON public.library;
CREATE TRIGGER trg_library_updated_at
BEFORE UPDATE ON public.library
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 5. BOOK TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.book (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  author VARCHAR(255) NOT NULL,
  thumbnail TEXT,
  description TEXT,
  owner_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  library_id INTEGER REFERENCES public.library(id) ON DELETE CASCADE,
  borrower_id UUID REFERENCES public.profile(id) ON DELETE SET NULL,
  is_private INTEGER NOT NULL DEFAULT 0,
  borrowed_at TIMESTAMPTZ DEFAULT NOW(),
  return_by_date TIMESTAMPTZ,
  status VARCHAR(100) NOT NULL,
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updatedat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_book_updated_at ON public.book;
CREATE TRIGGER trg_book_updated_at
BEFORE UPDATE ON public.book
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 6. LIBRARY_ACCESS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.library_access (
  id SERIAL PRIMARY KEY,
  library_id INTEGER NOT NULL REFERENCES public.library(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  status access_status_enum NOT NULL DEFAULT 'pending',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updatedat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_library_access_updated_at ON public.library_access;
CREATE TRIGGER trg_library_access_updated_at
BEFORE UPDATE ON public.library_access
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 7. BOOK_ACCESS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.book_access (
  id SERIAL PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES public.book(id) ON DELETE CASCADE,
  borrower_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  library_id INTEGER NOT NULL REFERENCES public.library(id) ON DELETE CASCADE,
  status access_status_enum NOT NULL DEFAULT 'pending',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  return_by_date TIMESTAMPTZ,
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updatedat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_book_access_updated_at ON public.book_access;
CREATE TRIGGER trg_book_access_updated_at
BEFORE UPDATE ON public.book_access
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 8. BOOK_HANDOVERS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.book_handovers (
  id SERIAL PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES public.book(id) ON DELETE CASCADE,
  lender_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  borrower_id UUID NOT NULL REFERENCES public.profile(id) ON DELETE CASCADE,
  meeting_location VARCHAR(255),
  meeting_date DATE,
  meeting_time TIME,
  handover_status access_status_enum NOT NULL DEFAULT 'pending',
  book_handover_type handover_type_enum NOT NULL DEFAULT 'borrow',
  handover_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  borrower_phone_number VARCHAR(20),
  last_editor_id UUID REFERENCES public.profile(id) ON DELETE SET NULL,
  lender_phone_number VARCHAR(20),
  handover_pin INTEGER,
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updatedat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_book_handovers_updated_at ON public.book_handovers;
CREATE TRIGGER trg_book_handovers_updated_at
BEFORE UPDATE ON public.book_handovers
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 9. WISHLIST & WISHLIST_BOOK TABLES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.wishlist (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profile(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  accessibility BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updatedat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_wishlist_updated_at ON public.wishlist;
CREATE TRIGGER trg_wishlist_updated_at
BEFORE UPDATE ON public.wishlist
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS public.wishlist_book (
  id SERIAL PRIMARY KEY,
  wishlist_id INTEGER NOT NULL REFERENCES public.wishlist(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES public.book(id)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  category VARCHAR(100),
  createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_wishlist_book UNIQUE (wishlist_id, book_id)
);

CREATE INDEX IF NOT EXISTS idx_wishlist_user_id ON public.wishlist(user_id);
CREATE INDEX IF NOT EXISTS idx_wishlist_book_wishlist_id ON public.wishlist_book(wishlist_id);