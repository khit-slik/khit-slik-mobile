package expo.modules.reportpdfexport

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class ReportPdfExportModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ReportPdfExport")
    Constant("supportsDeliExcel") { true }

    lateinit var documentLauncher: AppContextActivityResultLauncher<String, DocumentResult>

    RegisterActivityContracts {
      documentLauncher = registerForActivityResult(CreatePdfDocumentContract())
    }

    AsyncFunction("saveAsync") Coroutine { requestId: String, filename: String ->
      require(REQUEST_ID.matches(requestId)) { "Invalid report request ID" }
      require(FILENAME.matches(filename) || DELI_FILENAME.matches(filename)) { "Invalid report filename" }

      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val source = withContext(Dispatchers.IO) {
        val directory = File(context.cacheDir, "report-pdf/$requestId").canonicalFile
        val file = File(directory, filename).canonicalFile
        if (file.parentFile != directory || !file.isFile) throw IOException("Report file is missing")
        file
      }

      val result = documentLauncher.launch(filename)
      if (result.cancelled) return@Coroutine false
      val destination = result.uri ?: throw IOException("The file picker returned no destination")
      withContext(Dispatchers.IO) {
        val resolver = context.contentResolver
        try {
          val output = resolver.openOutputStream(destination, "w")
            ?: throw IOException("Could not open the selected file for writing")
          output.use { stream -> source.inputStream().use { it.copyTo(stream) } }
        } catch (error: IOException) {
          runCatching { DocumentsContract.deleteDocument(resolver, destination) }
          throw error
        } catch (error: SecurityException) {
          runCatching { DocumentsContract.deleteDocument(resolver, destination) }
          throw error
        }
      }
      true
    }
  }

  private data class DocumentResult(val cancelled: Boolean, val uri: Uri?)

  private class CreatePdfDocumentContract : AppContextActivityResultContract<String, DocumentResult> {
    override fun createIntent(context: Context, input: String) =
      Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = if (input.endsWith(".xlsx")) {
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        } else {
          "application/pdf"
        }
        putExtra(Intent.EXTRA_TITLE, input)
      }

    override fun parseResult(input: String, resultCode: Int, intent: Intent?) =
      DocumentResult(resultCode != Activity.RESULT_OK, intent?.data)
  }

  private companion object {
    val REQUEST_ID = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")
    val DELI_FILENAME = Regex("""KhitSilk-Deli-(cashdown|cod)-[1-9][0-9]*-[0-9]{8}-[0-9]{6}\.xlsx""")
    val FILENAME = Regex("""report-[a-z]+-(all|[0-9]{4}-[0-9]{2}-[0-9]{2})\.pdf""")
  }
}
