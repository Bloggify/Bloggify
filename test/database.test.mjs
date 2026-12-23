import test from "node:test";
import assert from "node:assert/strict";
import parseDbUri from "parse-db-uri";
import { configureDatabase } from "../lib/database.js";

const configure = (db_uri, { foundModels = true, session = true, production = false, db_options } = {}) => {
    const options = { db_uri, server: { session } };
    if (db_options) {
        options.db_options = db_options;
    }
    const log = () => {};
    const plugins = configureDatabase(options, {
        foundModels,
        modelsDir: "/app/models",
        production,
        log
    });
    return { options, plugins, log };
};

for (const scheme of ["postgres", "postgresql"]) {
    test(`${scheme} URI configures PostgreSQL models and sessions`, () => {
        const { options, plugins, log } = configure(`${scheme}://user:secret@db.example:5432/app`);
        const uri = "postgres://user:secret@db.example:5432/app";

        assert.equal(options.db_uri, uri);
        assert.equal(options.db_options.dialect, "postgres");
        assert.deepEqual(options.server.session, {
            store: "connect-pg-simple",
            storeOptions: { conString: uri, createTableIfMissing: true }
        });
        assert.equal(plugins.length, 1);
        assert.equal(plugins[0][0], "bloggify-sequelize");
        assert.equal(plugins[0][1].uri, uri);
        assert.equal(plugins[0][1].models_dir, "/app/models");
        assert.equal(plugins[0][1].options.dialect, "postgres");
        assert.deepEqual(plugins[0][1].options.pool, { max: 5, min: 0, idle: 10000 });
        assert.deepEqual(plugins[0][1].options.define, { underscored: true });
        assert.equal(plugins[0][1].options.logging, log);
    });
}

test("PostgreSQL models work with sessions disabled", () => {
    const { options, plugins } = configure("postgres://user:secret@db.example/app", {
        session: false
    });
    assert.equal(plugins[0][0], "bloggify-sequelize");
    assert.equal(options.server.session, false);
});

test("PostgreSQL sessions work without a models directory", () => {
    const { options, plugins } = configure("postgres://user:secret@db.example/app", {
        foundModels: false
    });
    assert.deepEqual(plugins, []);
    assert.equal(options.server.session.store, "connect-pg-simple");
});

test("PostgreSQL suppresses SQL logging in production", () => {
    const { plugins } = configure("postgres://user:secret@db.example/app", { production: true });
    assert.equal(plugins[0][1].options.logging, false);
});

test("PostgreSQL passes custom db_options to Sequelize, with URI fields taking precedence", () => {
    const { plugins } = configure("postgresql://user:secret@db.example:5432/app", {
        db_options: {
            pool: { max: 20 },
            dialectOptions: { ssl: true },
            dialect: "mysql",
            host: "other.example",
            user: "other",
            database: "other"
        }
    });
    const { uri, options } = plugins[0][1];
    assert.equal(uri, "postgres://user:secret@db.example:5432/app");
    assert.equal(options.pool.max, 20);
    assert.deepEqual(options.dialectOptions, { ssl: true });
    assert.equal(options.dialect, "postgres");
    assert.equal(options.host, "db.example");
    assert.equal(options.user, "user");
    assert.equal(options.database, "app");
});

test("The supplied db_options object is not mutated", () => {
    const db_options = { pool: { max: 20 }, dialect: "mysql", host: "other.example" };
    const { options } = configure("postgresql://user:secret@db.example:5432/app", { db_options });
    assert.notEqual(options.db_options, db_options);
    assert.deepEqual(db_options, { pool: { max: 20 }, dialect: "mysql", host: "other.example" });
});

test("Sequelize options are only the defaults and URI fields when db_options is absent", () => {
    const uri = "postgres://user:secret@db.example:5432/app";
    const { plugins, log } = configure(uri);
    assert.deepEqual(plugins[0][1].options, {
        pool: { max: 5, min: 0, idle: 10000 },
        logging: log,
        define: { underscored: true },
        ...parseDbUri(uri)
    });
});

test("SQLite passes custom db_options but keeps the storage path from the URI", () => {
    const { options, plugins } = configure("sqlite://data/db.sqlite3", {
        db_options: { storage: "other.sqlite3", retry: { max: 3 } }
    });
    assert.deepEqual(plugins[0][1].options.retry, { max: 3 });
    assert.equal(plugins[0][1].options.storage, "data/db.sqlite3");
    assert.equal(options.server.session.storeOptions.path, "data/db.sqlite3");
});

test("MongoDB passes custom db_options to Mongoose", () => {
    const { plugins } = configure("mongodb://db.example/app", {
        db_options: { maxPoolSize: 20 }
    });
    assert.equal(plugins[0][0], "bloggify-mongoose");
    assert.equal(plugins[0][1].maxPoolSize, 20);
    assert.equal(plugins[0][1].uri, "mongodb://db.example/app");
    assert.equal(plugins[0][1].models_dir, "/app/models");
});

test("MySQL still configures its session store and Sequelize plugin", () => {
    const { options, plugins } = configure("mysql://user:secret@db.example:3306/app");
    assert.equal(options.server.session.store, "express-mysql-session");
    assert.deepEqual(options.server.session.storeOptions, {
        user: "user", password: "secret", host: "db.example", port: 3306, database: "app"
    });
    assert.equal(plugins[0][0], "bloggify-sequelize");
    assert.equal(plugins[0][1].options.dialect, "mysql");
});

test("SQLite still uses its file for models and sessions", () => {
    const { options, plugins } = configure("sqlite://data/db.sqlite3");
    assert.equal(options.db_uri, "data/db.sqlite3");
    assert.equal(options.server.session.store, "express-session-sqlite");
    assert.equal(options.server.session.storeOptions.path, "data/db.sqlite3");
    assert.equal(plugins[0][1].options.storage, "data/db.sqlite3");
});

test("MongoDB still uses its session store and Mongoose plugin", () => {
    const { options, plugins } = configure("mongodb://db.example/app");
    assert.equal(options.server.session.store, "connect-mongo");
    assert.equal(plugins[0][0], "bloggify-mongoose");
    assert.equal(plugins[0][1].models_dir, "/app/models");
});

test("No database URI leaves sessions alone", () => {
    const { options, plugins } = configure(undefined);
    assert.deepEqual(plugins, []);
    assert.equal(options.server.session, true);
});
