-- Datos ficticios para las bases locales de desarrollo y demo. Los clubes y estadios son
-- nombres reconocibles; personas, encuentros y resultados son inventados.
\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(81, 2027);
DO $seed$
DECLARE
  v_league uuid;
  v_season uuid;
  v_sport uuid;
  v_rule uuid;
  v_actor uuid;
  v_person uuid;
  v_category uuid;
  v_season_category uuid;
  v_group uuid;
  v_club uuid;
  v_affiliation uuid;
  v_team uuid;
  v_venue uuid;
  v_matchday uuid;
  v_teams uuid[];
  v_venues uuid[];
  v_order integer[];
  c integer;
  i integer;
  p integer;
  r integer;
  k integer;
  v_last integer;
  v_home integer;
  v_away integer;
  v_start timestamptz;
  v_birth date;
  v_names text[] := ARRAY['Arsenal','Aston Villa','Chelsea','Liverpool','Manchester City','Manchester United','Newcastle United','Tottenham Hotspur'];
  v_stadiums text[] := ARRAY['Emirates Stadium','Villa Park','Stamford Bridge','Anfield','Etihad Stadium','Old Trafford','St James'' Park','Tottenham Hotspur Stadium'];
  v_first text[] := ARRAY['Daniel','Marco','Adrián','Javier','Samuel','Iván','Nicolás','Óscar','Bruno','Gabriel','Héctor','Luis'];
  v_surnames text[] := ARRAY['García','Torres','Martínez','Morales','Navarro','Castillo','Vega','Ruiz','Santos','Romero','Flores','Mendoza'];
BEGIN
  IF current_database() NOT IN ('pdgld_demo','gestor_ligas_dev') THEN
    RAISE EXCEPTION 'Este escenario solo puede cargarse en las bases locales de desarrollo o demo';
  END IF;
  IF EXISTS (SELECT 1 FROM sports_management.leagues WHERE name = 'Premier League · Demostración') THEN
    RAISE NOTICE 'La liga Premier de demostración ya existe; no se duplicaron datos';
    RETURN;
  END IF;
  SELECT id INTO v_sport FROM sports_management.sports WHERE code = 'SOCCER';
  IF v_sport IS NULL THEN RAISE EXCEPTION 'Falta el deporte SOCCER'; END IF;

  INSERT INTO sports_management.people(first_name,paternal_surname)
  VALUES ('Cuenta','Demostración') RETURNING id INTO v_person;
  INSERT INTO sports_management.users(person_id,username,email,password_hash,is_active,must_change_password)
  VALUES (v_person,'seed-premier-demo','seed-premier-demo@example.invalid','!disabled',false,false)
  RETURNING id INTO v_actor;
  PERFORM set_config('app.user_id',v_actor::text,true);
  PERFORM set_config('app.reason','Carga local de datos ficticios Premier para demostración',true);

  INSERT INTO sports_management.leagues(name,timezone)
  VALUES ('Premier League · Demostración','Europe/London') RETURNING id INTO v_league;
  INSERT INTO sports_management.seasons(league_id,sport_id,name,start_date,end_date,status)
  VALUES (v_league,v_sport,'Temporada 2026/27 · Demo','2026-08-01','2027-05-31','ACTIVE')
  RETURNING id INTO v_season;
  INSERT INTO sports_management.competition_rules(season_id,version_number)
  VALUES (v_season,1) RETURNING id INTO v_rule;

  FOR c IN 1..3 LOOP
    INSERT INTO sports_management.categories(league_id,sport_id,name)
    VALUES (v_league,v_sport,(ARRAY['Primera División','Sub-21','Sub-18'])[c])
    RETURNING id INTO v_category;
    INSERT INTO sports_management.season_categories
      (season_id,category_id,competition_rule_id,hierarchy_order,type,age_cutoff_date,competition_format,player_policy)
    VALUES (v_season,v_category,v_rule,c,'OPEN','2026-08-01','GROUP_STAGE',
      '{"timezone":"Europe/London","registrationDays":[1,2,3,4,5,6,7]}'::jsonb)
    RETURNING id INTO v_season_category;
    INSERT INTO sports_management.groups(season_id,season_category_id,name)
    VALUES (v_season,v_season_category,'Grupo único') RETURNING id INTO v_group;

    v_teams := ARRAY[]::uuid[];
    v_venues := ARRAY[]::uuid[];
    FOR i IN 1..8 LOOP
      SELECT id INTO v_club FROM sports_management.clubs
      WHERE league_id=v_league AND name=v_names[i];
      IF v_club IS NULL THEN
        INSERT INTO sports_management.clubs(league_id,reference_number,name)
        VALUES (v_league,'PREM-DEMO-'||i,v_names[i]) RETURNING id INTO v_club;
        INSERT INTO sports_management.club_affiliations
          (season_id,club_id,league_id,reference_number,uniform_colors,status,requested_by,reviewed_by,reviewed_at,review_reason)
        VALUES (v_season,v_club,v_league,'PREM-DEMO-AF-'||i,'Colores de demostración','APPROVED',v_actor,v_actor,now(),'Afiliación ficticia de demostración')
        RETURNING id INTO v_affiliation;
        IF c=1 THEN
          INSERT INTO sports_management.venues(league_id,code,name,address,owner_club_id,match_duration_minutes,buffer_minutes)
          VALUES (v_league,'PREM-DEMO-V-'||i,v_stadiums[i],'Ubicación de demostración',v_club,90,15)
          RETURNING id INTO v_venue;
          INSERT INTO sports_management.venue_availability(venue_id,starts_at,ends_at,type,reason)
          VALUES (v_venue,'2026-08-01 00:00+00','2027-06-01 00:00+00','AVAILABLE','Disponibilidad ficticia para demostración');
        END IF;
      ELSE
        SELECT id INTO v_affiliation FROM sports_management.club_affiliations
        WHERE club_id=v_club AND season_id=v_season;
      END IF;
      SELECT id INTO v_venue FROM sports_management.venues WHERE league_id=v_league AND code='PREM-DEMO-V-'||i;
      INSERT INTO sports_management.club_affiliation_categories
        (affiliation_id,season_id,category_id,authorized_by,authorized_at)
      VALUES (v_affiliation,v_season,v_category,v_actor,now());
      INSERT INTO sports_management.teams(club_id,reference_number,name)
      VALUES (v_club,'PREM-DEMO-T-'||c||'-'||i,v_names[i]||CASE c WHEN 1 THEN '' WHEN 2 THEN ' Sub-21' ELSE ' Sub-18' END)
      RETURNING id INTO v_team;
      INSERT INTO sports_management.season_teams
        (season_id,team_id,club_id,season_category_id,status)
      VALUES (v_season,v_team,v_club,v_season_category,'REGISTERED')
      RETURNING id INTO v_team;
      UPDATE sports_management.season_teams SET group_id=v_group WHERE id=v_team;
      v_teams := array_append(v_teams,v_team);
      v_venues := array_append(v_venues,v_venue);
      FOR p IN 1..11 LOOP
        v_birth := make_date(CASE c WHEN 1 THEN 1998 WHEN 2 THEN 2006 ELSE 2009 END,
          ((p+i-2)%12)+1,((p*2+i-2)%27)+1);
        INSERT INTO sports_management.people(first_name,paternal_surname,maternal_surname,birth_date,curp)
        VALUES (v_first[((p+i+c-3)%12)+1],v_surnames[((p*2+i+c-3)%12)+1],v_surnames[((p*3+i+c-3)%12)+1],
          v_birth,'XAXX'||to_char(v_birth,'YYMMDD')||'HZZZZZ'||(i-1)::text||((p-1)%10)::text)
        RETURNING id INTO v_person;
        INSERT INTO sports_management.player_registrations
          (person_id,season_id,season_team_id,reference_number,jersey_number,status)
        VALUES (v_person,v_season,v_team,'PREM-DEMO-P-'||c||'-'||i||'-'||p,p,'ACTIVE');
      END LOOP;
    END LOOP;

    v_order := ARRAY[1,2,3,4,5,6,7,8];
    FOR r IN 1..7 LOOP
      INSERT INTO sports_management.matchdays(season_id,number,start_date,end_date)
      VALUES (v_season,(c-1)*7+r,('2027-01-09'::date+(r-1)*7),('2027-01-10'::date+(r-1)*7))
      RETURNING id INTO v_matchday;
      FOR k IN 1..4 LOOP
        v_home := v_order[k];
        v_away := v_order[9-k];
        IF (r+k)%2=0 THEN v_home:=v_order[9-k]; v_away:=v_order[k]; END IF;
        v_start := ('2027-01-09 12:00+00'::timestamptz + (r-1)*interval '7 days'
          + CASE c WHEN 1 THEN interval '0 hour' WHEN 2 THEN interval '3 hours' ELSE interval '24 hours' END);
        INSERT INTO sports_management.matches
          (season_id,group_id,matchday_id,number,home_team_id,away_team_id,venue_id,starts_at,ends_at,reserved_until,status_id,notes)
        VALUES (v_season,v_group,v_matchday,'PREM-'||c||'-'||r||'-'||k,v_teams[v_home],v_teams[v_away],v_venues[v_home],
          v_start,v_start+interval '90 minutes',v_start+interval '105 minutes',
          sports_management.get_match_status_id('SCHEDULED'),'Encuentro ficticio para demostración');
      END LOOP;
      v_last := v_order[8];
      FOR k IN REVERSE 8..3 LOOP v_order[k]:=v_order[k-1]; END LOOP;
      v_order[2]:=v_last;
    END LOOP;
  END LOOP;

  FOR i IN 1..5 LOOP
    INSERT INTO sports_management.people(first_name,paternal_surname,maternal_surname)
    VALUES (v_first[i+2],v_surnames[i+4],v_surnames[i+6]) RETURNING id INTO v_person;
    INSERT INTO sports_management.referees(person_id,is_active) VALUES (v_person,true) RETURNING id INTO v_team;
    INSERT INTO sports_management.referee_availability(referee_id,starts_at,ends_at,is_available)
    VALUES (v_team,'2027-01-01 00:00+00','2027-04-01 00:00+00',true);
  END LOOP;
  RAISE NOTICE 'Premier demo: 8 clubes, 24 equipos, 264 jugadores, 5 árbitros y 84 partidos';
END $seed$;
COMMIT;
