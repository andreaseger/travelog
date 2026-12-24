package io.a6.travelog.cover

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import io.a6.travelog.data.Paths
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.dayFor
import io.a6.travelog.travelog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate

/**
 * What the widget needs the network for: sending what was ticked off on it, and the newest plan. Android runs
 * it once there is a connection; a tap on the widget doesn't wait for it.
 */
class CoverSync : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** Both may run at once, in this one service. */
    private val running = mutableMapOf<Int, Job>()

    override fun onStartJob(params: JobParameters): Boolean {
        running[params.jobId] =
            scope.launch {
                val now = Instant.now()
                val trip = CoverWidget.tripOf(travelog, now)
                val paths =
                    if (trip == null) {
                        emptyList()
                    } else {
                        val today = LocalDate.parse(trip.dayFor(Clock.now(trip, now).date))
                        listOf(today, today.plusDays(1))
                            .map { it.toString() }
                            .filter { it <= trip.trip.endDate }
                            .map { Paths.day(trip.trip.id, it) } + Paths.trip(trip.trip.id)
                    }
                travelog.sync(paths)
                CoverWidget.draw(this@CoverSync)
                // Android tries again ever more rarely, which would hold up the plan too: that is asked for anew.
                jobFinished(params, params.jobId == SEND && travelog.writes.value.isNotEmpty())
            }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        running.remove(params.jobId)?.cancel()
        return true
    }

    companion object {
        private const val FETCH = 1
        private const val SEND = 2

        /** [send]: soon, because something was ticked off. */
        fun ask(
            context: Context,
            send: Boolean,
        ) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            val id = if (send) SEND else FETCH
            // One that waits for a connection does for all that is asked meanwhile.
            if (jobs.getPendingJob(id) != null) return

            fun job(soon: Boolean) =
                JobInfo
                    .Builder(id, ComponentName(context, CoverSync::class.java))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setExpedited(soon)
                    .build()
            // Android allows only so many that can't wait.
            if (jobs.schedule(job(send)) != JobScheduler.RESULT_SUCCESS && send) jobs.schedule(job(false))
        }
    }
}
