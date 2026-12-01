const form = document.getElementById("transaction-form");
form.addEventListener("submit", function(event){
    event.preventDefault();

    const description = document.getElementById("description").value;
    const amount = document.getElementById("amount").value;
    const type =document.getElementById("type").value;
    console.log(description,amount,type);
});