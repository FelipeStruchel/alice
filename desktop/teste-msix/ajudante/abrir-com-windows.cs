// Liga e desliga "Abrir a Alice com o Windows" no pacote da Store. A tarefa de início só responde a um programa
// com a identidade do pacote: o Electron não tem essa chamada, e um powershell aberto pelo app fica sem a identidade.
// Este programa mora dentro do pacote e, por isso, tem. Uso: abrir-com-windows.exe estado|ligar|desligar|notificacoes
using System;
using System.Threading;
using Windows.ApplicationModel;
using Windows.Foundation;
using Windows.UI.Notifications;

static class Programa
{
    static T Esperar<T>(IAsyncOperation<T> op)
    {
        while (op.Status == AsyncStatus.Started) Thread.Sleep(20);
        return op.GetResults();
    }

    static int Main(string[] args)
    {
        try
        {
            string oque = args.Length > 0 ? args[0] : "estado";
            if (oque == "notificacoes")
            {
                Console.WriteLine(ToastNotificationManager.CreateToastNotifier().Setting + ", no historico: " + ToastNotificationManager.History.GetHistory().Count);
                return 0;
            }
            StartupTask t = Esperar(StartupTask.GetAsync("AliceAoEntrar"));
            if (oque == "ligar") Esperar(t.RequestEnableAsync());
            if (oque == "desligar") t.Disable();
            Console.WriteLine(Esperar(StartupTask.GetAsync("AliceAoEntrar")).State);
            return 0;
        }
        catch (Exception e) { Console.WriteLine("erro: " + e.Message); return 1; }
    }
}
