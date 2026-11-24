-- The schema of a v2 database at its last migration (0004), as the home's has it.

CREATE TABLE agent_facts (
	id INTEGER NOT NULL, 
	text VARCHAR(300) NOT NULL, 
	created_at FLOAT NOT NULL, 
	run_id VARCHAR(32), 
	CONSTRAINT pk_agent_facts PRIMARY KEY (id)
);

CREATE TABLE agent_runs (
	id VARCHAR(32) NOT NULL, 
	session_id VARCHAR(32) NOT NULL, 
	client_id VARCHAR(32) NOT NULL, 
	role VARCHAR(16) NOT NULL, 
	model VARCHAR(200) NOT NULL, 
	started_at FLOAT NOT NULL, 
	duration FLOAT NOT NULL, 
	outcome VARCHAR(16) NOT NULL, 
	error TEXT NOT NULL, 
	spoken BOOLEAN NOT NULL, 
	request TEXT NOT NULL, 
	reply TEXT NOT NULL, 
	messages JSON NOT NULL, 
	steps JSON NOT NULL, 
	shown JSON NOT NULL, 
	input_tokens INTEGER NOT NULL, 
	output_tokens INTEGER NOT NULL, 
	CONSTRAINT pk_agent_runs PRIMARY KEY (id)
);

CREATE TABLE agent_sessions (
	id VARCHAR(32) NOT NULL, 
	client_id VARCHAR(32) NOT NULL, 
	created_at FLOAT NOT NULL, 
	last_at FLOAT NOT NULL, 
	CONSTRAINT pk_agent_sessions PRIMARY KEY (id)
);

CREATE TABLE alembic_version (
	version_num VARCHAR(32) NOT NULL, 
	CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

CREATE TABLE automation_runs (
	id VARCHAR(32) NOT NULL, 
	automation VARCHAR(64) NOT NULL, 
	name VARCHAR(100) NOT NULL, 
	cause VARCHAR(300) NOT NULL, 
	started_at FLOAT NOT NULL, 
	duration FLOAT NOT NULL, 
	outcome VARCHAR(16) NOT NULL, 
	steps JSON NOT NULL, 
	CONSTRAINT pk_automation_runs PRIMARY KEY (id)
);

CREATE TABLE automations (
	id VARCHAR(64) NOT NULL, 
	name VARCHAR(100) NOT NULL, 
	enabled BOOLEAN NOT NULL, 
	triggers JSON NOT NULL, 
	conditions JSON NOT NULL, 
	steps JSON NOT NULL, 
	created_at FLOAT NOT NULL, 
	updated_at FLOAT NOT NULL, 
	CONSTRAINT pk_automations PRIMARY KEY (id)
);

CREATE TABLE clients (
	id VARCHAR(32) NOT NULL, 
	name VARCHAR(100) NOT NULL, 
	role VARCHAR(16) NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	created_at FLOAT NOT NULL, 
	last_seen_at FLOAT, 
	revoked_at FLOAT, 
	CONSTRAINT pk_clients PRIMARY KEY (id), 
	CONSTRAINT uq_clients_token_hash UNIQUE (token_hash)
);

CREATE TABLE connection_kv (
	connection_id VARCHAR(64) NOT NULL, 
	"key" VARCHAR(200) NOT NULL, 
	value JSON, 
	CONSTRAINT pk_connection_kv PRIMARY KEY (connection_id, "key")
);

CREATE TABLE connections (
	id VARCHAR(64) NOT NULL, 
	plugin VARCHAR(64) NOT NULL, 
	enabled BOOLEAN NOT NULL, 
	settings JSON NOT NULL, 
	guests JSON NOT NULL, 
	created_at FLOAT NOT NULL, 
	updated_at FLOAT NOT NULL, 
	CONSTRAINT pk_connections PRIMARY KEY (id)
);

CREATE TABLE last_states (
	entity_id VARCHAR(200) NOT NULL, 
	type VARCHAR(130) NOT NULL, 
	value JSON NOT NULL, 
	at FLOAT NOT NULL, 
	CONSTRAINT pk_last_states PRIMARY KEY (entity_id)
);

CREATE TABLE push_subscriptions (
	id VARCHAR(64) NOT NULL, 
	client_id VARCHAR(32) NOT NULL, 
	endpoint TEXT NOT NULL, 
	p256dh VARCHAR(200) NOT NULL, 
	auth VARCHAR(100) NOT NULL, 
	created_at FLOAT NOT NULL, 
	CONSTRAINT pk_push_subscriptions PRIMARY KEY (id)
);

CREATE INDEX ix_agent_runs_session_id ON agent_runs (session_id);

CREATE INDEX ix_agent_runs_started_at ON agent_runs (started_at);

CREATE INDEX ix_agent_sessions_client_id ON agent_sessions (client_id);

CREATE INDEX ix_automation_runs_automation ON automation_runs (automation);

CREATE INDEX ix_automation_runs_started_at ON automation_runs (started_at);

CREATE INDEX ix_connections_plugin ON connections (plugin);

CREATE INDEX ix_push_subscriptions_client_id ON push_subscriptions (client_id);

INSERT INTO alembic_version VALUES ('0004');
