package com.aegis.mobile.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface ProtocolDao {
    @Query("SELECT * FROM medical_protocols ORDER BY title ASC")
    fun observeAll(): Flow<List<MedicalProtocolEntity>>

    @Query("SELECT * FROM medical_protocols ORDER BY title ASC")
    suspend fun getAll(): List<MedicalProtocolEntity>

    @Query("SELECT * FROM medical_protocols WHERE intent = :intent LIMIT 1")
    suspend fun getByIntent(intent: String): MedicalProtocolEntity?

    @Query("SELECT COUNT(*) FROM medical_protocols")
    suspend fun count(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<MedicalProtocolEntity>)
}
