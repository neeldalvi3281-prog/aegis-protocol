package com.aegis.mobile.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

val MIGRATION_2_3 = object : Migration(2, 3) {
    override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE IF NOT EXISTS `medical_protocols` (" +
                "`protocolId` TEXT NOT NULL, `intent` TEXT NOT NULL, " +
                "`title` TEXT NOT NULL, `warning` TEXT, `stepsJson` TEXT NOT NULL, " +
                "`escalation` TEXT, `disclaimer` TEXT NOT NULL, `source` TEXT NOT NULL, " +
                "`sourceUrl` TEXT, `license` TEXT NOT NULL, `version` TEXT NOT NULL, " +
                "PRIMARY KEY(`protocolId`))"
        )
    }
}

@Database(
    entities = [TacticalMessage::class, MedicalProtocolEntity::class],
    version = 3,
    exportSchema = false
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun messageDao(): MessageDao
    abstract fun protocolDao(): ProtocolDao

    companion object {
        @Volatile
        private var INSTANCE: AppDatabase? = null

        fun getDatabase(context: Context): AppDatabase {
            return INSTANCE ?: synchronized(this) {
                val instance = Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "aegis_database"
                )
                .fallbackToDestructiveMigration()
                .addMigrations(MIGRATION_2_3)
                .build()
                INSTANCE = instance
                instance
            }
        }
    }
}
