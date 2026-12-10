-- =============================================================
-- EC.WO — Migration 1 : les tables de base
--
-- La boucle du MVP : Entreprise → Produit → Vidéo → QR code
--
-- Règles de sécurité (Row Level Security) :
--   • tout le monde peut LIRE (le consommateur qui scanne n'a pas de compte)
--   • seule l'entreprise connectée peut CRÉER / MODIFIER / SUPPRIMER
--     ses propres données
--
-- Cette migration fonctionne que l'option « exposer automatiquement
-- les nouvelles tables » soit activée ou non : les autorisations
-- sont écrites explicitement plus bas (GRANT).
-- =============================================================


-- -------------------------------------------------------------
-- 1. ENTREPRISES
--    Une fiche par compte : owner_id = l'utilisateur Supabase Auth
--    qui gère cette entreprise.
-- -------------------------------------------------------------
create table public.entreprises (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null unique references auth.users (id) on delete cascade,
  nom         text not null check (char_length(nom) between 2 and 120),
  activite    text check (char_length(activite) <= 160),
  ville       text check (char_length(ville) <= 120),
  site_web    text check (site_web is null or site_web ~* '^https?://'),
  created_at  timestamptz not null default now()
);

comment on table public.entreprises is 'Entreprises, artisans, producteurs qui montrent leur savoir-faire';


-- -------------------------------------------------------------
-- 2. PRODUITS
--    Une entreprise peut avoir plusieurs produits.
-- -------------------------------------------------------------
create table public.produits (
  id             uuid primary key default gen_random_uuid(),
  entreprise_id  uuid not null references public.entreprises (id) on delete cascade,
  nom            text not null check (char_length(nom) between 2 and 160),
  description    text check (char_length(description) <= 2000),
  created_at     timestamptz not null default now()
);

create index produits_entreprise_id_idx on public.produits (entreprise_id);

comment on table public.produits is 'Produits fabriqués par les entreprises';


-- -------------------------------------------------------------
-- 3. VIDÉOS
--    Le fichier vidéo est dans Supabase Storage (bucket « videos ») :
--    ici on garde seulement son chemin, pas la vidéo elle-même.
-- -------------------------------------------------------------
create table public.videos (
  id              uuid primary key default gen_random_uuid(),
  produit_id      uuid not null references public.produits (id) on delete cascade,
  storage_path    text not null unique,
  duree_secondes  integer check (duree_secondes between 1 and 600),
  created_at      timestamptz not null default now()
);

create index videos_produit_id_idx on public.videos (produit_id);

comment on table public.videos is 'Vidéos de fabrication (le fichier est dans Storage)';


-- -------------------------------------------------------------
-- 4. QR CODES
--    Le code court imprimé sur le produit : ecwo.fr/p/<code>
--    Un produit peut avoir plusieurs QR codes (ex. plusieurs emballages).
-- -------------------------------------------------------------
create table public.qr_codes (
  id          uuid primary key default gen_random_uuid(),
  produit_id  uuid not null references public.produits (id) on delete cascade,
  code        text not null unique check (code ~ '^[A-Za-z0-9]{5,12}$'),
  created_at  timestamptz not null default now()
);

create index qr_codes_produit_id_idx on public.qr_codes (produit_id);

comment on table public.qr_codes is 'Codes courts imprimés sur les produits, menant à la vidéo';


-- =============================================================
-- SÉCURITÉ
-- =============================================================

-- On active la Row Level Security sur les 4 tables :
-- sans règle explicite, plus personne ne peut rien faire.
alter table public.entreprises enable row level security;
alter table public.produits    enable row level security;
alter table public.videos      enable row level security;
alter table public.qr_codes    enable row level security;


-- -------------------------------------------------------------
-- Autorisations de base (GRANT) : QUI peut atteindre les tables
--   anon          = visiteur sans compte (le consommateur)
--   authenticated = entreprise connectée
-- Les règles RLS ci-dessous décident ensuite QUELLES LIGNES.
-- -------------------------------------------------------------

-- Visiteurs : lecture seule. Pour les entreprises, on ne montre pas
-- owner_id (l'identifiant du compte) au public.
grant select (id, nom, activite, ville, site_web, created_at) on public.entreprises to anon;
grant select on public.produits, public.videos, public.qr_codes to anon;

-- Entreprises connectées : lecture + écriture (limitée par les règles RLS)
grant select, insert, update, delete
  on public.entreprises, public.produits, public.videos, public.qr_codes
  to authenticated;


-- -------------------------------------------------------------
-- Lecture publique : tout le monde peut voir les fiches,
-- les produits, les vidéos et les QR codes
-- -------------------------------------------------------------
create policy "Lecture publique des entreprises"
  on public.entreprises for select to anon, authenticated
  using (true);

create policy "Lecture publique des produits"
  on public.produits for select to anon, authenticated
  using (true);

create policy "Lecture publique des vidéos"
  on public.videos for select to anon, authenticated
  using (true);

create policy "Lecture publique des QR codes"
  on public.qr_codes for select to anon, authenticated
  using (true);


-- -------------------------------------------------------------
-- Écriture : chaque entreprise ne gère que SES données
-- ((select auth.uid()) = l'utilisateur connecté ; le « select »
--  autour permet à PostgreSQL de ne le calculer qu'une fois)
-- -------------------------------------------------------------

-- Entreprises : sa propre fiche
create policy "Créer sa fiche entreprise"
  on public.entreprises for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy "Modifier sa fiche entreprise"
  on public.entreprises for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Supprimer sa fiche entreprise"
  on public.entreprises for delete to authenticated
  using (owner_id = (select auth.uid()));


-- Produits : ceux de son entreprise
create policy "Créer ses produits"
  on public.produits for insert to authenticated
  with check (exists (
    select 1 from public.entreprises e
    where e.id = entreprise_id and e.owner_id = (select auth.uid())
  ));

create policy "Modifier ses produits"
  on public.produits for update to authenticated
  using (exists (
    select 1 from public.entreprises e
    where e.id = entreprise_id and e.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.entreprises e
    where e.id = entreprise_id and e.owner_id = (select auth.uid())
  ));

create policy "Supprimer ses produits"
  on public.produits for delete to authenticated
  using (exists (
    select 1 from public.entreprises e
    where e.id = entreprise_id and e.owner_id = (select auth.uid())
  ));


-- Vidéos : celles des produits de son entreprise
create policy "Créer ses vidéos"
  on public.videos for insert to authenticated
  with check (exists (
    select 1 from public.produits p
    join public.entreprises e on e.id = p.entreprise_id
    where p.id = produit_id and e.owner_id = (select auth.uid())
  ));

create policy "Modifier ses vidéos"
  on public.videos for update to authenticated
  using (exists (
    select 1 from public.produits p
    join public.entreprises e on e.id = p.entreprise_id
    where p.id = produit_id and e.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.produits p
    join public.entreprises e on e.id = p.entreprise_id
    where p.id = produit_id and e.owner_id = (select auth.uid())
  ));

create policy "Supprimer ses vidéos"
  on public.videos for delete to authenticated
  using (exists (
    select 1 from public.produits p
    join public.entreprises e on e.id = p.entreprise_id
    where p.id = produit_id and e.owner_id = (select auth.uid())
  ));


-- QR codes : ceux des produits de son entreprise
-- (pas de modification : un QR imprimé ne doit jamais changer de code)
create policy "Créer ses QR codes"
  on public.qr_codes for insert to authenticated
  with check (exists (
    select 1 from public.produits p
    join public.entreprises e on e.id = p.entreprise_id
    where p.id = produit_id and e.owner_id = (select auth.uid())
  ));

create policy "Supprimer ses QR codes"
  on public.qr_codes for delete to authenticated
  using (exists (
    select 1 from public.produits p
    join public.entreprises e on e.id = p.entreprise_id
    where p.id = produit_id and e.owner_id = (select auth.uid())
  ));
