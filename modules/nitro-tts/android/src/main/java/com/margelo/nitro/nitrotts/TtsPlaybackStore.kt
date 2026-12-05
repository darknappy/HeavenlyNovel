package com.margelo.nitro.nitrotts

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.util.Locale

internal object TtsPlaybackStore {
    private const val TAG = "TtsPlaybackStore"

    private val ownerHandler = Handler(Looper.getMainLooper())
    private val stateListeners = TtsListenerRegistry<TtsPlaybackState>()
    private val progressListeners = TtsListenerRegistry<TtsProgress>()
    private val errorListeners = TtsListenerRegistry<String>()
    private val snapshotListeners = TtsListenerRegistry<TtsPlaybackSnapshot>()
    private val sleepTimerListeners = TtsListenerRegistry<TtsSleepTimerState>()
    private val pendingInitialization = mutableListOf<(Result<Unit>) -> Unit>()

    private var applicationContext: Context? = null
    private var engine: TextToSpeech? = null
    private var boundEngineName: String? = null
    private var isReady = false
    private var paragraphs: List<TtsParagraph> = emptyList()
    private var currentIndex = 0
    private var metadata: TtsMetadata? = null
    private var settings = TtsSettings(null, null, 1.0, 1.0)
    private var state = TtsPlaybackState.IDLE
    private var generation = 0L
    private var expectContinuation = false

    private var sleepTimerMode: TtsSleepTimerMode? = null
    private var remainingDurationMs = 0L
    private var remainingChapters = 0
    private var durationStartedAtMs: Long? = null
    private var chapterTimerExpired = false

    private var audioManager: AudioManager? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private var hasAudioFocus = false
    private var resumeOnFocusGain = false

    private val sleepTimerTick = object : Runnable {
        override fun run() {
            if (sleepTimerMode != TtsSleepTimerMode.DURATION || state != TtsPlaybackState.PLAYING) {
                return
            }
            if (currentRemainingDurationMs() <= 0L) {
                expireDurationTimer()
                return
            }
            emitSleepTimer()
            ownerHandler.postDelayed(this, TIMER_TICK_MS)
        }
    }

    fun prepare(context: Context, completion: (Result<Unit>) -> Unit) {
        runOnOwner {
            applicationContext = context.applicationContext
            if (audioManager == null) {
                audioManager =
                    applicationContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            }
            if (isReady && boundEngineName == settings.engineName) {
                completion(Result.success(Unit))
                return@runOnOwner
            }

            pendingInitialization.add(completion)
            bindEngine(settings.engineName)
        }
    }

    /** Lists text-to-speech engines installed on the device. */
    fun listEngines(context: Context): List<TtsEngine> {
        val packageManager = context.packageManager
        val intent = Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE)
        val resolveInfos = packageManager.queryIntentServices(
            intent,
            PackageManager.GET_META_DATA,
        )
        return resolveInfos
            .map { resolveInfo ->
                TtsEngine(
                    name = resolveInfo.serviceInfo.packageName,
                    label = resolveInfo.serviceInfo.loadLabel(packageManager).toString(),
                )
            }
            .distinctBy { it.name }
            .sortedBy { it.label.lowercase() }
    }

    /** Lists voices offered by `engineName`, probing it independently of the active engine. */
    fun listVoices(
        context: Context,
        engineName: String?,
        completion: (Result<List<TtsVoice>>) -> Unit,
    ) {
        runOnOwner {
            var probe: TextToSpeech? = null
            val listener = TextToSpeech.OnInitListener { status ->
                runOnOwner {
                    val result = if (status == TextToSpeech.SUCCESS) {
                        val voices = probe?.voices
                            ?.map { voice ->
                                TtsVoice(
                                    identifier = voice.name,
                                    name = voice.name,
                                    language = voice.locale?.toLanguageTag(),
                                )
                            }
                            ?.sortedBy { it.name }
                            ?: emptyList()
                        Result.success(voices)
                    } else {
                        Result.failure(
                            IllegalStateException("No se pudo iniciar el motor de texto a voz seleccionado."),
                        )
                    }
                    probe?.shutdown()
                    probe = null
                    completion(result)
                }
            }
            probe = if (engineName != null) {
                TextToSpeech(context.applicationContext, listener, engineName)
            } else {
                TextToSpeech(context.applicationContext, listener)
            }
        }
    }

    /**
     * (Re)binds [engine] to [engineName], shutting down any previously bound engine.
     * A selected engine that is no longer installed falls back to the system
     * default instead of leaving TTS mute.
     */
    private fun bindEngine(engineName: String?, allowDefaultFallback: Boolean = true) {
        val context = checkNotNull(applicationContext)
        isReady = false
        engine?.stop()
        engine?.shutdown()
        engine = null

        val listener = TextToSpeech.OnInitListener { status ->
            runOnOwner {
                if (status == TextToSpeech.SUCCESS) {
                    isReady = true
                    boundEngineName = engineName
                    if (engineName == null) {
                        // The fallback engine is now in charge; remember it so
                        // speakCurrent() does not retry the broken selection.
                        settings = settings.copy(engineName = null)
                    }
                    engine?.setOnUtteranceProgressListener(progressListener)
                    completeInitialization(Result.success(Unit))
                } else {
                    engine?.shutdown()
                    engine = null
                    if (engineName != null && allowDefaultFallback) {
                        Log.w(
                            TAG,
                            "TTS engine '$engineName' failed to initialize; falling back to the system default.",
                        )
                        bindEngine(null, allowDefaultFallback = false)
                    } else {
                        Log.e(TAG, "The text-to-speech engine failed to initialize.")
                        completeInitialization(
                            Result.failure(
                                IllegalStateException(
                                    "No se pudo iniciar el motor de texto a voz seleccionado.",
                                ),
                            ),
                        )
                    }
                }
            }
        }
        engine = if (engineName != null) {
            TextToSpeech(context, listener, engineName)
        } else {
            TextToSpeech(context, listener)
        }
    }

    fun load(
        nextParagraphs: Array<TtsParagraph>,
        initialIndex: Int,
        nextMetadata: TtsMetadata,
        nextSettings: TtsSettings,
        options: TtsLoadOptions,
    ) {
        requireReady()
        require(nextParagraphs.isNotEmpty()) { "The TTS queue cannot be empty." }

        generation += 1
        engine?.stop()
        // Dropping blank paragraphs shifts every index, so the requested
        // paragraph is located by id rather than by its position.
        val requestedId = nextParagraphs.getOrNull(initialIndex)?.id
        paragraphs = nextParagraphs.filter { it.text.isNotBlank() }
        require(paragraphs.isNotEmpty()) { "The TTS queue contains no readable paragraphs." }
        currentIndex = paragraphs.indexOfFirst { it.id == requestedId }
            .takeIf { it >= 0 }
            ?: initialIndex.coerceIn(paragraphs.indices)
        metadata = nextMetadata
        settings = nextSettings
        expectContinuation = options.expectContinuation
        state = TtsPlaybackState.PAUSED
        emitProgress()
        emitState()

        val context = checkNotNull(applicationContext)
        try {
            TtsPlaybackService.start(context)
        } catch (error: Throwable) {
            // Android 12+ refuses to start a foreground service from the
            // background. Speech still works while the app is in front, so
            // this must not abort playback.
        }
    }

    fun play() {
        requireReady()
        check(paragraphs.isNotEmpty()) { "Load a paragraph queue before starting TTS." }
        speakCurrent()
    }

    /**
     * Manual pause (from the user, media notification, or MediaSession controls).
     * Always wins over a later focus regain — even if we're currently paused because of a
     * transient focus loss (e.g. a call), calling this makes sure TTS stays paused once the
     * call ends instead of auto-resuming.
     */
    fun pause() {
        resumeOnFocusGain = false
        abandonAudioFocus()
        pauseEngine()
    }

    fun stop() {
        generation += 1
        engine?.stop()
        paragraphs = emptyList()
        currentIndex = 0
        metadata = null
        expectContinuation = false
        state = TtsPlaybackState.IDLE
        resumeOnFocusGain = false
        abandonAudioFocus()
        clearSleepTimer(emit = true)
        emitState()
        applicationContext?.let { TtsPlaybackService.stop(it) }
    }

    /** Stops the engine and marks playback paused, without touching audio focus. */
    private fun pauseEngine() {
        if (state != TtsPlaybackState.PLAYING) {
            return
        }
        freezeDurationTimer()
        generation += 1
        engine?.stop()
        state = TtsPlaybackState.PAUSED
        emitState()
    }

    /**
     * Requests playback focus so the system can tell us to pause for a call or other audio
     * that genuinely needs exclusive use of the speaker. Duck-only interruptions (notification
     * sounds, alerts) are left alone - see [handleAudioFocusChange].
     */
    private fun requestAudioFocus(): Boolean {
        if (hasAudioFocus) return true
        val manager = audioManager ?: return false

        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val attributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attributes)
                .setOnAudioFocusChangeListener(audioFocusChangeListener, ownerHandler)
                .build()
            audioFocusRequest = request
            manager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        } else {
            @Suppress("DEPRECATION")
            manager.requestAudioFocus(
                audioFocusChangeListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN,
            ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        }
        hasAudioFocus = granted
        return granted
    }

    private fun abandonAudioFocus() {
        if (!hasAudioFocus) return
        val manager = audioManager
        if (manager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { manager.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                manager.abandonAudioFocus(audioFocusChangeListener)
            }
        }
        hasAudioFocus = false
    }

    private val audioFocusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        runOnOwner { handleAudioFocusChange(focusChange) }
    }

    private fun handleAudioFocusChange(focusChange: Int) {
        when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                // Another app now owns audio focus outright (e.g. a call was answered).
                hasAudioFocus = false
                resumeOnFocusGain = false
                pauseEngine()
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                // Something needs exclusive use of the speaker for a short while
                // Pause and remember to resume once it's done.
                resumeOnFocusGain = state == TtsPlaybackState.PLAYING
                pauseEngine()
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                hasAudioFocus = true
                if (resumeOnFocusGain) {
                    resumeOnFocusGain = false
                    play()
                }
            }
        }
    }

    fun skipPrevious() {
        check(paragraphs.isNotEmpty()) { "Load a paragraph queue before seeking." }
        currentIndex = (currentIndex - 1).coerceAtLeast(0)
        speakCurrent()
    }

    fun skipNext() {
        check(paragraphs.isNotEmpty()) { "Load a paragraph queue before seeking." }
        if (currentIndex >= paragraphs.lastIndex) {
            completeQueue()
            return
        }
        currentIndex += 1
        speakCurrent()
    }

    fun replayCurrent() {
        check(paragraphs.isNotEmpty()) { "Load a paragraph queue before replaying." }
        speakCurrent()
    }

    fun seekTo(index: Int) {
        check(paragraphs.isNotEmpty()) { "Load a paragraph queue before seeking." }
        currentIndex = index.coerceIn(paragraphs.indices)
        speakCurrent()
    }

    fun updateSettings(nextSettings: TtsSettings) {
        requireReady()
        val shouldResume = state == TtsPlaybackState.PLAYING
        settings = nextSettings
        if (shouldResume) {
            speakCurrent()
        }
    }

    fun setSleepTimer(config: TtsSleepTimerConfig) {
        ownerHandler.removeCallbacks(sleepTimerTick)
        chapterTimerExpired = false
        durationStartedAtMs = null
        when (config.mode) {
            TtsSleepTimerMode.DURATION -> {
                val seconds = config.durationSeconds?.toLong()
                    ?: throw IllegalArgumentException("A duration timer requires durationSeconds.")
                require(seconds in 60..86_340) { "Duration must be between 1 minute and 23 hours 59 minutes." }
                sleepTimerMode = TtsSleepTimerMode.DURATION
                remainingDurationMs = seconds * 1_000L
                remainingChapters = 0
                if (state == TtsPlaybackState.PLAYING) {
                    startDurationTimer()
                }
            }
            TtsSleepTimerMode.CHAPTERS -> {
                val chapters = config.chapterCount?.toInt()
                    ?: throw IllegalArgumentException("A chapter timer requires chapterCount.")
                require(chapters in 1..999) { "Chapter count must be between 1 and 999." }
                sleepTimerMode = TtsSleepTimerMode.CHAPTERS
                remainingChapters = chapters
                remainingDurationMs = 0L
            }
        }
        emitSleepTimer()
    }

    fun cancelSleepTimer() {
        clearSleepTimer(emit = true)
    }

    fun addStateListener(listener: (TtsPlaybackState) -> Unit): () -> Unit {
        runOnOwner { listener(state) }
        return stateListeners.add(listener)
    }

    fun addProgressListener(listener: (TtsProgress) -> Unit): () -> Unit {
        runOnOwner { currentProgress()?.let(listener) }
        return progressListeners.add(listener)
    }

    fun addErrorListener(listener: (String) -> Unit): () -> Unit {
        return errorListeners.add(listener)
    }

    fun addSnapshotListener(listener: (TtsPlaybackSnapshot) -> Unit): () -> Unit {
        listener(snapshot())
        return snapshotListeners.add(listener)
    }

    fun addSleepTimerListener(listener: (TtsSleepTimerState) -> Unit): () -> Unit {
        runOnOwner { listener(sleepTimerState()) }
        return sleepTimerListeners.add(listener)
    }

    fun snapshot(): TtsPlaybackSnapshot {
        return TtsPlaybackSnapshot(state, metadata, currentProgress(), sleepTimerState())
    }

    private fun speakCurrent() {
        if (engine == null || settings.engineName != boundEngineName) {
            pendingInitialization.add { result ->
                result.fold(
                    onSuccess = { speakCurrent() },
                    onFailure = {
                        fail("No se pudo iniciar el motor de texto a voz seleccionado.")
                    },
                )
            }
            bindEngine(settings.engineName)
            return
        }

        if (!requestAudioFocus()) {
            fail(
                "No se pudo obtener el foco de audio; otra aplicación o una llamada puede estar usando el audio.",
            )
            return
        }

        val activeEngine = checkNotNull(engine)
        val paragraph = paragraphs[currentIndex]
        generation += 1
        val utteranceId = utteranceId(generation, currentIndex)

        activeEngine.setSpeechRate(settings.rate.toFloat().coerceIn(0.1f, 4.0f))
        activeEngine.setPitch(settings.pitch.toFloat().coerceIn(0.1f, 2.0f))
        if (!applyVoice(activeEngine)) {
            fail(
                "No hay ninguna voz de texto a voz disponible. " +
                    "Instala los datos de voz en los ajustes de texto a voz de Android.",
            )
            return
        }

        var result = activeEngine.speak(
            paragraph.text,
            TextToSpeech.QUEUE_FLUSH,
            Bundle(),
            utteranceId,
        )
        if (result == TextToSpeech.ERROR) {
            // A stale voice, or a language the engine has no data for, makes
            // speak() fail without a reason. Retry once on the engine defaults
            // instead of giving up on the whole chapter.
            activeEngine.voice = activeEngine.defaultVoice
            activeEngine.setLanguage(Locale.getDefault())
            result = activeEngine.speak(
                paragraph.text,
                TextToSpeech.QUEUE_FLUSH,
                Bundle(),
                utteranceId,
            )
        }
        if (result == TextToSpeech.ERROR) {
            fail("El motor de texto a voz rechazó el párrafo actual.")
            return
        }

        state = TtsPlaybackState.PLAYING
        startDurationTimer()
        resumeOnFocusGain = false
        emitProgress()
        emitState()
    }

    /**
     * Applies the selected voice, falling back to whatever voice the engine
     * already has. Forcing [Locale.getDefault] here used to leave engines
     * without data for the device language speaking silently.
     */
    private fun applyVoice(activeEngine: TextToSpeech): Boolean {
        val voiceIdentifier = settings.voiceIdentifier
        if (!voiceIdentifier.isNullOrBlank()) {
            val selectedVoice = activeEngine.voices?.firstOrNull {
                it.name == voiceIdentifier
            }
            if (selectedVoice != null) {
                if (activeEngine.setVoice(selectedVoice) == TextToSpeech.SUCCESS) {
                    return true
                }
                Log.w(
                    TAG,
                    "The selected TTS voice '$voiceIdentifier' was rejected; using the engine default.",
                )
            } else {
                Log.w(
                    TAG,
                    "The selected TTS voice '$voiceIdentifier' is not available; using the engine default.",
                )
            }
        }

        if (activeEngine.voice != null) {
            return true
        }

        val fallbackLocales = listOf(Locale.getDefault(), Locale.US, Locale.ENGLISH)
        for (locale in fallbackLocales) {
            val result = activeEngine.setLanguage(locale)
            if (
                result == TextToSpeech.LANG_AVAILABLE ||
                result == TextToSpeech.LANG_COUNTRY_AVAILABLE ||
                result == TextToSpeech.LANG_COUNTRY_VAR_AVAILABLE
            ) {
                return true
            }
        }
        Log.e(
            TAG,
            "No TTS voice is available for ${Locale.getDefault()} or English.",
        )
        return false
    }

    private fun advance(utteranceId: String) {
        if (utteranceId != utteranceId(generation, currentIndex)) {
            return
        }
        if (currentIndex >= paragraphs.lastIndex) {
            completeQueue()
            return
        }
        currentIndex += 1
        speakCurrent()
    }

    private fun completeQueue() {
        if (state == TtsPlaybackState.LOADING || state == TtsPlaybackState.COMPLETED) return
        generation += 1
        engine?.stop()
        freezeDurationTimer()
        val expiredAtBoundary = completeChapterTimer()
        if (expectContinuation) {
            state = TtsPlaybackState.LOADING
        } else {
            state = TtsPlaybackState.COMPLETED
            if (!expiredAtBoundary) {
                clearSleepTimer(emit = true)
            }
        }
        emitState()
        if (!expectContinuation) {
            applicationContext?.let { TtsPlaybackService.stop(it) }
        }
    }

    private fun fail(message: String) {
        Log.e(TAG, message)
        generation += 1
        engine?.stop()
        freezeDurationTimer()
        abandonAudioFocus()
        state = TtsPlaybackState.ERROR
        errorListeners.emit(message)
        emitState()
    }

    private fun emitState() {
        stateListeners.emit(state)
        snapshotListeners.emit(snapshot())
    }

    private fun emitSleepTimer() {
        val timerState = sleepTimerState()
        sleepTimerListeners.emit(timerState)
        snapshotListeners.emit(snapshot())
    }

    private fun startDurationTimer() {
        if (sleepTimerMode != TtsSleepTimerMode.DURATION || durationStartedAtMs != null) {
            return
        }
        durationStartedAtMs = SystemClock.elapsedRealtime()
        ownerHandler.removeCallbacks(sleepTimerTick)
        ownerHandler.postDelayed(sleepTimerTick, TIMER_TICK_MS)
    }

    private fun freezeDurationTimer() {
        if (sleepTimerMode != TtsSleepTimerMode.DURATION) return
        remainingDurationMs = currentRemainingDurationMs()
        durationStartedAtMs = null
        ownerHandler.removeCallbacks(sleepTimerTick)
        emitSleepTimer()
    }

    private fun currentRemainingDurationMs(): Long {
        val startedAt = durationStartedAtMs ?: return remainingDurationMs
        return (remainingDurationMs - (SystemClock.elapsedRealtime() - startedAt)).coerceAtLeast(0L)
    }

    private fun expireDurationTimer() {
        clearSleepTimer(emit = false)
        pauseEngine()
        emitSleepTimer()
    }

    private fun completeChapterTimer(): Boolean {
        if (sleepTimerMode != TtsSleepTimerMode.CHAPTERS) return false
        remainingChapters = (remainingChapters - 1).coerceAtLeast(0)
        if (remainingChapters == 0) {
            sleepTimerMode = null
            chapterTimerExpired = true
            emitSleepTimer()
            return true
        }
        emitSleepTimer()
        return false
    }

    private fun clearSleepTimer(emit: Boolean) {
        ownerHandler.removeCallbacks(sleepTimerTick)
        sleepTimerMode = null
        remainingDurationMs = 0L
        remainingChapters = 0
        durationStartedAtMs = null
        chapterTimerExpired = false
        if (emit) emitSleepTimer()
    }

    private fun sleepTimerState(): TtsSleepTimerState {
        val mode = sleepTimerMode
        val remainingSeconds = if (mode == TtsSleepTimerMode.DURATION) {
            ((currentRemainingDurationMs() + 999L) / 1_000L).toDouble()
        } else null
        return TtsSleepTimerState(
            active = mode != null,
            expired = chapterTimerExpired,
            mode = mode,
            remainingSeconds = remainingSeconds,
            remainingChapters = if (mode == TtsSleepTimerMode.CHAPTERS) remainingChapters.toDouble() else null,
        )
    }

    private fun emitProgress() {
        val progress = currentProgress() ?: return
        progressListeners.emit(progress)
        snapshotListeners.emit(snapshot())
    }

    private fun currentProgress(): TtsProgress? {
        val paragraph = paragraphs.getOrNull(currentIndex) ?: return null
        return TtsProgress(
            index = currentIndex.toDouble(),
            total = paragraphs.size.toDouble(),
            paragraphId = paragraph.id,
        )
    }

    private fun utteranceId(queueGeneration: Long, index: Int): String {
        return "lnreader-$queueGeneration-$index"
    }

    private fun completeInitialization(result: Result<Unit>) {
        val callbacks = pendingInitialization.toList()
        pendingInitialization.clear()
        callbacks.forEach { it(result) }
    }

    private fun requireReady() {
        check(isReady) { "The text-to-speech engine is not ready." }
    }

    private fun runOnOwner(operation: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            operation()
        } else {
            ownerHandler.post(operation)
        }
    }

    private val progressListener = object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String) {
            runOnOwner {
                if (utteranceId == utteranceId(generation, currentIndex)) {
                    state = TtsPlaybackState.PLAYING
                    emitState()
                }
            }
        }

        override fun onDone(utteranceId: String) {
            runOnOwner { advance(utteranceId) }
        }

        @Deprecated("Deprecated by Android")
        override fun onError(utteranceId: String) {
            runOnOwner {
                if (utteranceId == utteranceId(generation, currentIndex)) {
                    fail("El motor de texto a voz falló durante la reproducción.")
                }
            }
        }

        override fun onError(utteranceId: String, errorCode: Int) {
            runOnOwner {
                if (utteranceId == utteranceId(generation, currentIndex)) {
                    // -3 means the voice has no data installed, which is the
                    // usual reason a device stays silent right after starting.
                    val reason = when (errorCode) {
                        TextToSpeech.ERROR_NOT_INSTALLED_YET ->
                            "La voz seleccionada no tiene datos instalados en este dispositivo."
                        TextToSpeech.ERROR_SYNTHESIS ->
                            "El motor no pudo sintetizar el texto; puede que falten los datos de la voz."
                        TextToSpeech.ERROR_SERVICE ->
                            "No se pudo conectar con el motor de texto a voz."
                        TextToSpeech.ERROR_NETWORK, TextToSpeech.ERROR_NETWORK_TIMEOUT ->
                            "La voz necesita conexión a internet para sintetizar el texto."
                        else -> "El motor de texto a voz falló con el código de error $errorCode."
                    }
                    fail(reason)
                }
            }
        }
    }

    private const val TIMER_TICK_MS = 1_000L
}
