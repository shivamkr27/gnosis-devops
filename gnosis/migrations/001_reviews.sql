CREATE TABLE public.reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reviewer_name varchar(100) NOT NULL, review_text text NOT NULL,
 rating integer DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
 status varchar(20) DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
 approve_token varchar(64) UNIQUE NOT NULL, reject_token varchar(64) UNIQUE NOT NULL,
 created_at timestamp DEFAULT now()
);