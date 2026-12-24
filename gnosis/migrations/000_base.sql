CREATE EXTENSION IF NOT EXISTS pgcrypto;



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;


CREATE TABLE public.battle_history (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_code character varying(20) NOT NULL,
    type character varying(10),
    host_id uuid,
    subject_name character varying(100),
    level_number integer,
    participants jsonb,
    results jsonb,
    created_at timestamp without time zone DEFAULT now(),
    winner_id uuid,
    CONSTRAINT battle_history_type_check CHECK (((type)::text = ANY (ARRAY[('1v1'::character varying)::text, ('group'::character varying)::text])))
);



CREATE TABLE public.daily_activity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    activity_date date NOT NULL,
    levels_completed integer DEFAULT 0
);



CREATE TABLE public.friendships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    requester_id uuid,
    receiver_id uuid,
    status character varying(20) DEFAULT 'pending'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    CONSTRAINT friendships_status_check CHECK (((status)::text = ANY (ARRAY[('pending'::character varying)::text, ('accepted'::character varying)::text])))
);



CREATE TABLE public.levels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    subject_id uuid,
    level_number integer NOT NULL,
    topic character varying(200) NOT NULL,
    xp_reward integer DEFAULT 100,
    created_at timestamp without time zone DEFAULT now(),
    CONSTRAINT levels_level_number_check CHECK (((level_number >= 1) AND (level_number <= 4)))
);



CREATE TABLE public.questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    level_id uuid,
    question_text text NOT NULL,
    option_a text NOT NULL,
    option_b text NOT NULL,
    option_c text NOT NULL,
    option_d text NOT NULL,
    correct_options jsonb NOT NULL,
    question_type character varying(20),
    timer_seconds integer DEFAULT 20,
    explanation text,
    source character varying(20) DEFAULT 'pregenerated'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    CONSTRAINT questions_question_type_check CHECK (((question_type)::text = ANY (ARRAY[('easy'::character varying)::text, ('medium'::character varying)::text, ('hard'::character varying)::text, ('tricky'::character varying)::text, ('core_concept'::character varying)::text, ('numerical'::character varying)::text, ('multi_correct'::character varying)::text])))
);



CREATE TABLE public.security_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    question text NOT NULL,
    answer_hash text NOT NULL,
    created_at timestamp without time zone DEFAULT now()
);



CREATE TABLE public.subjects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    order_index integer NOT NULL,
    created_at timestamp without time zone DEFAULT now()
);



CREATE TABLE public.user_progress (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    level_id uuid NOT NULL,
    subject_id uuid NOT NULL,
    status character varying(20) DEFAULT 'locked'::character varying,
    xp_earned integer DEFAULT 0,
    completed_at timestamp without time zone,
    answers jsonb DEFAULT '[]'::jsonb,
    CONSTRAINT user_progress_status_check CHECK (((status)::text = ANY (ARRAY[('locked'::character varying)::text, ('unlocked'::character varying)::text, ('complete'::character varying)::text])))
);



CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    username character varying(50) NOT NULL,
    email character varying(255) NOT NULL,
    password_hash text NOT NULL,
    total_xp integer DEFAULT 0,
    streak_count integer DEFAULT 0,
    last_active_date date,
    created_at timestamp without time zone DEFAULT now(),
    battle_wins integer DEFAULT 0,
    battle_losses integer DEFAULT 0,
    is_admin boolean DEFAULT false
);



CREATE TABLE public.xp_ledger (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    username character varying(50) NOT NULL,
    amount integer NOT NULL,
    source character varying(30),
    scope character varying(10),
    room_id character varying(20),
    awarded_at timestamp without time zone DEFAULT now(),
    CONSTRAINT xp_ledger_scope_check CHECK (((scope)::text = ANY (ARRAY[('global'::character varying)::text, ('room'::character varying)::text, ('event'::character varying)::text]))),
    CONSTRAINT xp_ledger_source_check CHECK (((source)::text = ANY (ARRAY[('lesson'::character varying)::text, ('streak_bonus'::character varying)::text, ('level_complete'::character varying)::text, ('battle'::character varying)::text])))
);



ALTER TABLE ONLY public.battle_history
    ADD CONSTRAINT battle_history_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.daily_activity
    ADD CONSTRAINT daily_activity_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.daily_activity
    ADD CONSTRAINT daily_activity_user_id_activity_date_key UNIQUE (user_id, activity_date);



ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_requester_id_receiver_id_key UNIQUE (requester_id, receiver_id);



ALTER TABLE ONLY public.levels
    ADD CONSTRAINT levels_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.levels
    ADD CONSTRAINT levels_subject_id_level_number_key UNIQUE (subject_id, level_number);



ALTER TABLE ONLY public.questions
    ADD CONSTRAINT questions_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.security_questions
    ADD CONSTRAINT security_questions_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.security_questions
    ADD CONSTRAINT security_questions_user_id_key UNIQUE (user_id);



ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_order_index_key UNIQUE (order_index);



ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.questions
    ADD CONSTRAINT unique_question UNIQUE (level_id, question_text);



ALTER TABLE ONLY public.user_progress
    ADD CONSTRAINT user_progress_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.user_progress
    ADD CONSTRAINT user_progress_user_id_level_id_key UNIQUE (user_id, level_id);



ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);



ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);



ALTER TABLE ONLY public.xp_ledger
    ADD CONSTRAINT xp_ledger_pkey PRIMARY KEY (id);



ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES public.users(id) ON DELETE CASCADE;



ALTER TABLE ONLY public.friendships
    ADD CONSTRAINT friendships_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.users(id) ON DELETE CASCADE;



ALTER TABLE ONLY public.levels
    ADD CONSTRAINT levels_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE;



ALTER TABLE ONLY public.questions
    ADD CONSTRAINT questions_level_id_fkey FOREIGN KEY (level_id) REFERENCES public.levels(id) ON DELETE CASCADE;



ALTER TABLE ONLY public.security_questions
    ADD CONSTRAINT security_questions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


